import { defineAgentTool, type PluginServerContribution } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  approve,
  beginMachineToken,
  catalog,
  connectionStatus,
  denyRequest,
  disconnectBitwarden,
  launchAuthentication,
  signInOptions,
  pendingRequests,
  listApprovals,
  listSecrets,
  revoke,
  saveMachineToken,
  zapierSignIn,
} from "./shared/contracts.js";
import { appAuthenticationTool, signInWithZapier } from "./server/app-authentication.js";
import { readConnectionToken } from "./server/app-connection-mcp.js";
import { Approvals } from "./server/approvals.js";
import { BitwardenActions, unavailable } from "./server/bitwarden.js";
import { bitwardenAgentTools } from "./server/bitwarden-tools.js";
import { listOneCliProviders, loginWithOneCli } from "./server/onecli.js";
import { providers } from "./shared/services.js";
import { resolveStateDirectory } from "./server/state-directory.js";
import { ClientSessions, SessionToken } from "./server/session-token.js";
import { TokenSubmissions } from "./server/token-submissions.js";

const contribute: PluginServerContribution = (server) => {
  const directory = resolveStateDirectory();
  const tokenStore = new SessionToken();
  const actions = new BitwardenActions(directory, tokenStore);
  const submissions = new TokenSubmissions();
  const lifetime = new AbortController();
  const approvals = new Approvals(actions);
  const sessions = new ClientSessions(() => {
    tokenStore.clear();
    actions.invalidateCredentials();
    submissions.clear();
    approvals.clear();
  });
  server.handle(beginMachineToken, () => {
    if (!sessions.signal) throw new Error(unavailable);
    return submissions.begin();
  });
  server.handle(saveMachineToken, ({ ticketId, envelope }) => {
    const signal = sessions.signal;
    if (!signal) throw new Error(unavailable);
    return submissions.complete(ticketId, envelope, (token) =>
      actions.saveToken(token, () => approvals.clear(), signal),
    );
  });
  server.handle(disconnectBitwarden, () => {
    sessions.reset();
    return { connected: false as const };
  });
  server.handle(connectionStatus, () => actions.connectionStatus());
  server.handle(catalog, () => actions.catalog());
  server.handle(signInOptions, async () => {
    const [available, zapierConfigured] = await Promise.all([
      listOneCliProviders(directory, lifetime.signal).catch(() => []),
      readConnectionToken(directory).then(
        () => true,
        () => false,
      ),
    ]);
    return { providers: available, zapierConfigured };
  });
  server.handle(zapierSignIn, (input) => signInWithZapier(directory, input, lifetime.signal));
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
    appAuthenticationTool(directory, lifetime.signal),
    defineAgentTool({
      name: "onecli_login",
      description:
        "Use when the user explicitly asks for OneCLI sign-in, CLI access, or direct API access for a listed provider, e.g. 'Sign in to Notion with OneCLI'. Do not use for Zapier app connections. Reuse an existing OneCLI OAuth connection or open the provider consent page on the Mac running Paseo. Never ask for a Bitwarden token or secret ID. An existing connection does not imply the agent has a grant.",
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
    submissions.close();
    approvals.close();
    actions.close();
    tokenStore.clear();
  };
};

export default contribute;
