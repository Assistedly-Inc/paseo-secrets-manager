import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { actionName, selection } from "../shared/contracts.js";
import { ApprovalRequired, type Approvals } from "./approvals.js";
import { unavailable } from "./bitwarden.js";

function scopeOf(agent: { id: string; workspaceId: string | null }) {
  return { agentId: agent.id, workspaceId: agent.workspaceId ?? null };
}

async function answer(operation: () => Promise<Record<string, unknown>> | Record<string, unknown>) {
  try {
    const result = await operation();
    return { text: JSON.stringify(result), structuredContent: result };
  } catch (error) {
    return { text: error instanceof ApprovalRequired ? error.message : unavailable, isError: true };
  }
}

// Paseo supplies an authenticated agent identity to native tools. Never take it as input.
export function bitwardenAgentTools(approvals: Approvals) {
  return [
    defineAgentTool({
      name: "bitwarden_list_approved",
      description:
        "List only the Bitwarden secret IDs and HTTPS actions the user approved for this chat. No secret values are returned.",
      input: z.object({}).strict(),
      execute: (_, { agent }) =>
        answer(() => ({
          approvals: approvals.list(agent.id).approvals.filter((grant) => !grant.used),
        })),
    }),
    defineAgentTool({
      name: "bitwarden_run_action",
      description:
        "Run a named preconfigured HTTPS action using Bitwarden Secrets Manager directly, without OneCLI credential selection. Requires chat approval. Returns HTTP status; configured Firecrawl searches also return bounded web result metadata. Never ask for secret values in chat.",
      input: selection,
      execute: (input, { agent, signal }) =>
        answer(() => approvals.run(scopeOf(agent), input, signal)),
    }),
    defineAgentTool({
      name: "bitwarden_request_approval",
      description:
        "Request and run one known host-configured action by name. The call waits for the user to approve or deny in Secrets. Approval automatically runs only this action and returns its result here. Continue from that result; do not list approvals, run the action again, or ask the user to send a follow-up. If denied, do not retry automatically.",
      input: z.object({ action: actionName }).strict(),
      execute: ({ action }, { agent, signal }) =>
        answer(() => approvals.request(scopeOf(agent), action, signal)),
    }),
  ];
}
