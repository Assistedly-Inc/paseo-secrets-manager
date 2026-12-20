import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

const agentId = z.string().min(1).max(128);
export const onePasswordActionName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const onePasswordMethod = z.enum(["HEAD", "GET"]);

export const onePasswordPending = defineSubscription({
  name: "onepassword.requests.pending",
  input: z.object({}).strict(),
  event: z.object({ agentIds: z.array(agentId) }).strict(),
});
export const onePasswordRequest = defineRpc({
  name: "onepassword.requests.get",
  input: z.object({ agentId }).strict(),
  output: z
    .object({
      request: z
        .object({
          id: z.uuid(),
          expiresAt: z.number(),
          action: onePasswordActionName,
          url: z.string(),
          method: onePasswordMethod,
          reference: z.string(),
        })
        .strict()
        .nullable(),
    })
    .strict(),
});
export const decideOnePasswordRequest = defineRpc({
  name: "onepassword.requests.decide",
  input: z.object({ agentId, requestId: z.uuid(), approve: z.boolean() }).strict(),
  output: z.object({ accepted: z.boolean() }).strict(),
});
