import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  decideOnePasswordRequest,
  onePasswordActionName,
  onePasswordPending,
  onePasswordRequest,
} from "../shared/onepassword.js";
import {
  OnePasswordApprovals,
  onePasswordSignal,
  onePasswordUnavailable,
} from "./onepassword-approvals.js";
import { onePasswordDirectory } from "./onepassword-host.js";
import { ClientSessions } from "./session-token.js";

export function registerOnePassword(server: PluginServerContext, lifetime: AbortSignal) {
  const approvals = new OnePasswordApprovals(onePasswordDirectory());
  const sessions = new ClientSessions(() => undefined);
  server.handle(onePasswordPending, (_, { push, signal }) => {
    sessions.watch(signal);
    const unsubscribe = approvals.subscribe(() => {
      void push({ agentIds: approvals.agents() }).catch(() => undefined);
    });
    if (signal.aborted) unsubscribe();
    else signal.addEventListener("abort", unsubscribe, { once: true });
  });
  server.handle(onePasswordRequest, ({ agentId }) => ({ request: approvals.get(agentId) }));
  server.handle(decideOnePasswordRequest, ({ agentId, requestId, approve }) => ({
    accepted:
      !!sessions.signal && !lifetime.aborted && approvals.decide(agentId, requestId, approve),
  }));
  server.addHook("agent.archive.after", async ({ agent }) => approvals.cancel(agent.id));
  return defineAgentTool({
    name: "onepassword_request_approval",
    title: "Approve a 1Password action",
    description:
      "Use only when the user requests a host-configured 1Password action by exact name. First tell the user to open Secrets & sign-in and review the pending 1Password request. This call waits up to four minutes for explicit approval in that chat, then runs once and returns only HTTP status. Do not ask for a token or reference, or retry automatically after deny, expiry, cancellation or failure.",
    input: z.object({ action: onePasswordActionName }).strict(),
    execute: async ({ action }, { agent, signal }) => {
      const client = sessions.signal;
      if (!client)
        return { text: "Open Paseo before requesting 1Password approval.", isError: true };
      try {
        const result = await approvals.request(
          agent.id,
          action,
          onePasswordSignal.any([signal, lifetime, client]),
        );
        return {
          text: JSON.stringify(result),
          structuredContent: result,
          isError: typeof result.status !== "number",
        };
      } catch {
        return {
          text: onePasswordUnavailable,
          isError: true,
        };
      }
    },
  });
}
