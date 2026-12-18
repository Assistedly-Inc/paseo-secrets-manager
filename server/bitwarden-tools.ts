import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { actionName, secretId, selection } from "../shared/contracts.js";
import { ApprovalRequired, CredentialMismatch, type Approvals } from "./approvals.js";
import { discoveryInput, type DiscoveryInput } from "./action-discovery.js";
import { actionInputs } from "../shared/action-inputs.js";
import { ActionInputError } from "./http-action.js";
import { unavailable, UnknownAction } from "./bitwarden.js";

async function answer(
  operation: () => Promise<Record<string, unknown>> | Record<string, unknown>,
  format: (result: Record<string, unknown>) => string = JSON.stringify,
) {
  try {
    const result = await operation();
    return { text: format(result), structuredContent: result };
  } catch (error) {
    return {
      text:
        error instanceof ApprovalRequired ||
        error instanceof CredentialMismatch ||
        error instanceof UnknownAction ||
        error instanceof ActionInputError
          ? error.message
          : unavailable,
      isError: true,
    };
  }
}

function discoveryText(input: DiscoveryInput, result: Record<string, unknown>) {
  if (
    result.status === "no_match" &&
    (input.secretId || secretId.safeParse(input.lookup).success)
  ) {
    return "Paseo can’t use this Bitwarden record with that service yet. Ask the person who manages this Paseo host to connect this record to the service. Don’t retry with a different record or ask for the key in chat.";
  }
  return JSON.stringify(result);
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
        "Run a named preconfigured HTTPS action using a matching unused approval returned by bitwarden_list_approved. Do not use a pasted ID as approval. If no matching approval exists, use bitwarden_request_approval instead. Returns HTTP status; configured research actions return bounded results. Never ask for secret values in chat.",
      input: selection,
      execute: (input, { agent, signal }) => answer(() => approvals.run(agent.id, input, signal)),
    }),
    defineAgentTool({
      name: "bitwarden_request_approval",
      description:
        "Request and run one host-configured action by exact name. For natural-language requests, use bitwarden_find_actions first; use inputs.query only for actions that require it. When the user specifies a Bitwarden ID, pass it as secretId to require that the action use it; never drop it to retry a mismatch. Before calling, tell the user to open Secrets & sign-in in this chat and select Approve once after reviewing the request. The call waits up to four minutes. Approval automatically runs only this action and returns its result here. Do not list approvals or run the action again. If denied, cancelled, or expired, do not retry automatically.",
      input: z
        .object({
          action: actionName,
          secretId: secretId.optional(),
          inputs: actionInputs.optional(),
        })
        .strict(),
      execute: ({ action, secretId: expectedId, inputs }, { agent, signal }) =>
        answer(
          () => approvals.request(agent.id, action, signal, expectedId, inputs),
          (result) =>
            result.status === "expired"
              ? "The Secrets approval expired. No request was sent. If the user asks to retry, submit a new request for review in this chat’s Secrets picker."
              : JSON.stringify(result),
        ),
    }),
    defineAgentTool({
      name: "bitwarden_find_actions",
      description:
        "Find eligible Bitwarden-backed actions when the user names a service or secret in plain language. Pass the service, credential name, action name, or alias as lookup, not the full prompt. If the only reference is a Bitwarden ID, pass that ID as lookup. Always keep a user-specified Bitwarden ID as secretId in the subsequent approval request. Discovery does not grant permission or run an action. If multiple actions fit the task, ask the user which one to use. For a new web search choose a matching action that accepts query input, not a preset. If no match exists, explain that no eligible host-configured action matches; do not guess action names or ask for secret values.",
      input: discoveryInput,
      execute: (input, { signal }) =>
        answer(
          () => approvals.findActions(input, signal),
          (result) => discoveryText(input, result),
        ),
    }),
  ];
}
