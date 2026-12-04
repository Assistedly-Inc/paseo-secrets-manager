import type { PluginServerContribution } from "@getpaseo/plugin/server";
import {
  approve,
  beginMachineToken,
  catalog,
  listApprovals,
  listSecrets,
  revoke,
  saveMachineToken,
} from "./shared/contracts.js";
import { Approvals } from "./server/approvals.js";
import { BitwardenActions, unavailable } from "./server/bitwarden.js";
import { bitwardenAgentTools } from "./server/bitwarden-tools.js";
import { resolveStateDirectory } from "./server/state-directory.js";
import { keyringStore } from "./server/token-store.js";
import { TokenSubmissions } from "./server/token-submissions.js";

const contribute: PluginServerContribution = (server) => {
  const directory = resolveStateDirectory();
  const actions = new BitwardenActions(directory, keyringStore(directory));
  const submissions = new TokenSubmissions();
  const approvals = new Approvals(actions);
  server.handle(beginMachineToken, () => submissions.begin());
  server.handle(saveMachineToken, ({ ticketId, envelope }) =>
    submissions.complete(ticketId, envelope, (token) =>
      actions.saveToken(token, () => approvals.clear()),
    ),
  );
  server.handle(catalog, () => actions.catalog());
  server.handle(listSecrets, () => actions.secrets());
  server.handle(listApprovals, ({ agentId }) => approvals.list(agentId));
  server.handle(approve, async ({ agentId, revision, ...selection }, { paseo }) => {
    const credentialRevision = actions.credentialRevision;
    const target = await actions.eligible(selection);
    if (target !== revision) throw new Error(unavailable);
    const agent = paseo.agents.ref(agentId);
    await agent.refresh();
    if (!agent.cwd || agent.archivedAt || actions.credentialRevision !== credentialRevision)
      throw new Error(unavailable);
    return approvals.add(agentId, selection, target);
  });
  server.handle(revoke, ({ agentId, ...selection }) => ({
    revoked: approvals.revoke(agentId, selection),
  }));
  server.addHook("agent.archive.after", async ({ agent }) => {
    approvals.revokeAgent(agent.id);
  });
  const tools = bitwardenAgentTools(approvals);
  server.addHook("agent.open.before", async ({ request }) =>
    request.purpose === "interactive"
      ? { ...request, tools: [...request.tools, ...tools] }
      : request,
  );
  return () => {
    submissions.close();
    approvals.close();
    actions.close();
  };
};

export default contribute;
