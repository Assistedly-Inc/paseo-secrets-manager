import { defineAgentTool, type PluginServerContribution } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  approve,
  beginMachineToken,
  catalog,
  connectionStatus,
  denyRequest,
  pendingRequests,
  listApprovals,
  listActionReceipts,
  listSecrets,
  revoke,
  saveMachineToken,
} from "./shared/contracts.js";
import { ActionReceipts } from "./server/action-receipts.js";
import { Approvals } from "./server/approvals.js";
import { BitwardenActions, unavailable } from "./server/bitwarden.js";
import { bitwardenAgentTools } from "./server/bitwarden-tools.js";
import { loginWithOneCli, providers } from "./server/onecli.js";
import { resolveStateDirectory } from "./server/state-directory.js";
import { keyringStore } from "./server/token-store.js";
import { TokenSubmissions } from "./server/token-submissions.js";

const contribute: PluginServerContribution = (server) => {
  const directory = resolveStateDirectory();
  const actions = new BitwardenActions(directory, keyringStore(directory));
  const submissions = new TokenSubmissions();
  const receipts = new ActionReceipts(directory);
  const approvals = new Approvals(actions, receipts);
  server.handle(beginMachineToken, () => submissions.begin());
  server.handle(saveMachineToken, ({ ticketId, envelope }) =>
    submissions.complete(ticketId, envelope, (token) =>
      actions.saveToken(token, () => approvals.clear()),
    ),
  );
  server.handle(connectionStatus, () => actions.connectionStatus());
  server.handle(catalog, () => actions.catalog());
  server.handle(listSecrets, () => actions.secrets());
  server.handle(listApprovals, ({ agentId }) => approvals.list(agentId));
  server.handle(listActionReceipts, async ({ agentId }, { paseo }) => {
    // The UI selects a chat, not a workspace. Resolve the scope on the daemon.
    try {
      const snapshot = (await paseo.agents.ref(agentId).refresh())?.agent;
      if (!snapshot || snapshot.id !== agentId) return { receipts: [], incomplete: true };
      return await receipts.list({
        agentId: snapshot.id,
        workspaceId: snapshot.workspaceId ?? null,
      });
    } catch {
      return { receipts: [], incomplete: true };
    }
  });
  server.handle(pendingRequests, (_, { push, signal }) => {
    const stop = approvals.subscribe(() => {
      void push(approvals.pendingAgents()).catch(() => undefined);
    });
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  server.handle(denyRequest, ({ agentId, requestId }) => ({
    denied: approvals.deny(agentId, requestId),
  }));
  server.handle(approve, async ({ agentId, revision, requestId, ...selection }, { paseo }) => {
    const credentialRevision = actions.credentialRevision;
    const target = await actions.eligible(selection);
    if (target.revision !== revision) throw new Error(unavailable);
    const agent = paseo.agents.ref(agentId);
    await agent.refresh();
    if (!agent.cwd || agent.archivedAt || actions.credentialRevision !== credentialRevision)
      throw new Error(unavailable);
    return requestId
      ? approvals.approveRequest(agentId, requestId, selection, target)
      : approvals.add(agentId, selection, target);
  });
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
  return async () => {
    submissions.close();
    const stopped = approvals.close();
    actions.close();
    await stopped;
    await receipts.flush();
  };
};

export default contribute;
