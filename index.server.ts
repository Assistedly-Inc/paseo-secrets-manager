import { defineAgentTool, type PluginServerContribution } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  approve,
  catalog,
  connectionStatus,
  connectBitwarden,
  denyRequest,
  launchAuthentication,
  pendingRequests,
  listApprovals,
  listSecrets,
  revoke,
} from "./shared/contracts.js";
import { Approvals } from "./server/approvals.js";
import { BitwardenActions, unavailable } from "./server/bitwarden.js";
import { bitwardenAgentTools } from "./server/bitwarden-tools.js";
import { loginWithOneCli } from "./server/onecli.js";
import { providers } from "./shared/services.js";
import { resolveStateDirectory } from "./server/state-directory.js";
import { ClientSessions } from "./server/client-sessions.js";

const contribute: PluginServerContribution = (server) => {
  const directory = resolveStateDirectory();
  const actions = new BitwardenActions(directory);
  const lifetime = new AbortController();
  const approvals = new Approvals(actions);
  const sessions = new ClientSessions(() => {
    actions.invalidateCredentials();
    approvals.clear();
  });
  server.handle(connectBitwarden, async ({ poll }) => {
    const signal = sessions.signal;
    if (!signal) return { status: "unavailable" as const };
    try {
      return await actions.connect(signal, poll);
    } catch {
      return { status: "unavailable" as const };
    }
  });
  server.handle(connectionStatus, () => actions.connectionStatus());
  server.handle(catalog, () => actions.catalog());
  server.handle(launchAuthentication, async ({ provider }) => {
    try {
      return { status: await loginWithOneCli(directory, provider, lifetime.signal) };
    } catch {
      return { status: "unavailable" as const };
    }
  });
  server.handle(listSecrets, () => actions.secrets());
  server.handle(listApprovals, ({ agentId }) => approvals.list(agentId));
  server.handle(pendingRequests, (_, { push, signal }) => {
    sessions.watch(signal);
    const stop = approvals.subscribe(() => {
      void push(approvals.pendingAgents()).catch(() => undefined);
    });
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  server.handle(denyRequest, ({ agentId, requestId }) => ({
    denied: approvals.deny(agentId, requestId),
  }));
  server.handle(
    approve,
    async ({ agentId, revision, requestId, inputs, ...selection }, { paseo }) => {
      const signal = sessions.signal;
      if (!signal) throw new Error(unavailable);
      const credentialRevision = actions.credentialRevision;
      if (inputs && !requestId) throw new Error(unavailable);
      const target = await actions.eligible(selection, inputs, revision);
      const agent = paseo.agents.ref(agentId);
      await agent.refresh();
      if (
        signal.aborted ||
        !agent.cwd ||
        agent.archivedAt ||
        actions.credentialRevision !== credentialRevision
      )
        throw new Error(unavailable);
      return requestId
        ? approvals.approveRequest(agentId, requestId, selection, target)
        : approvals.add(agentId, selection, target);
    },
  );
  server.handle(revoke, ({ agentId, ...selection }) => ({
    revoked: approvals.revoke(agentId, selection),
  }));
  server.addHook("agent.archive.after", async ({ agent }) => {
    approvals.revokeAgent(agent.id);
  });
  const tools = [
    ...bitwardenAgentTools(approvals),
    defineAgentTool({
      name: "onecli_login",
      description:
        "Use when the user explicitly asks to sign in, authenticate, or connect Gmail or GitHub, e.g. 'Login to Gmail'. Reuse an existing OneCLI OAuth connection or open the provider consent page on the Mac running Paseo. Never ask for a Bitwarden token or secret ID. An existing connection does not imply the agent has a grant.",
      input: z.object({ provider: providers }).strict(),
      execute: async ({ provider }, { signal }) => {
        try {
          const status = await loginWithOneCli(directory, provider, signal);
          const result = { provider, status };
          return { text: JSON.stringify(result), structuredContent: result };
        } catch {
          return {
            isError: true,
            text: "Could not start OneCLI login. Check the configured OneCLI plugin or use its OneCLI connections screen for browser consent.",
          };
        }
      },
    }),
  ];
  server.addHook("agent.open.before", async ({ request }) =>
    request.purpose === "interactive"
      ? { ...request, tools: [...request.tools, ...tools] }
      : request,
  );
  return () => {
    lifetime.abort();
    approvals.close();
    actions.close();
  };
};

export default contribute;
