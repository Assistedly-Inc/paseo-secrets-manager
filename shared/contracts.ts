import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { envelopeSchema, ticketSchema } from "./sealing.js";

export const secretId = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
export const actionName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const researchInput = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("search"),
      query: z
        .string()
        .min(1)
        .max(500)
        .refine((value) => value === value.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)),
    })
    .strict(),
  z
    .object({
      operation: z.literal("read"),
      url: z.string().min(1).max(2048),
    })
    .strict(),
]);
export type ResearchInput = z.output<typeof researchInput>;

const agentId = z.string().min(1).max(128);
export const selection = z.object({ secretId, action: actionName }).strict();
export type Selection = z.output<typeof selection>;
const secretRows = z.array(
  z.object({ secretId, name: z.string(), actions: z.array(actionName) }).strict(),
);
export const catalog = defineRpc({
  name: "bitwarden.catalog",
  input: z.object({}).strict(),
  output: z.object({
    connected: z.boolean(),
    accessible: z.number().int(),
    configured: z.number().int().nonnegative(),
    invalidActions: z.number().int().positive().optional(),
    secrets: secretRows,
    entries: z.array(
      selection.extend({
        name: z.string(),
        origin: z.string(),
        method: z.enum(["GET", "HEAD", "POST", "PUT"]),
        url: z.string(),
        auth: z.enum([
          "bearer",
          "basic",
          "api-key",
          "cloudflare-worker-secret",
          "firecrawl-search",
        ]),
        binding: z.string().optional(),
        query: z.string().optional(),
        credentialIds: z.array(secretId).min(1).max(2),
        revision,
      }),
    ),
  }),
});
export const connectionStatus = defineRpc({
  name: "bitwarden.connection.status",
  input: z.object({}).strict(),
  output: z.object({ connected: z.boolean() }).strict(),
});
export const listSecrets = defineRpc({
  name: "bitwarden.secrets.list",
  input: z.object({}).strict(),
  output: z.object({
    secrets: secretRows.nullable(),
  }),
});
export const listApprovals = defineRpc({
  name: "bitwarden.approvals.list",
  input: z.object({ agentId }).strict(),
  output: z.object({
    request: z
      .object({
        id: z.uuid(),
        action: actionName,
        revision,
        expiresAt: z.number(),
        research: z.object({ input: researchInput, secretId }).strict().optional(),
      })
      .nullable()
      .optional(),
    approvals: z.array(
      selection.extend({
        expiresAt: z.number(),
        used: z.boolean().optional(),
        research: z.literal(true).optional(),
        outcome: z
          .union([z.number().int(), z.literal("in-flight"), z.literal("no-result")])
          .optional(),
      }),
    ),
  }),
});
export const pendingRequests = defineSubscription({
  name: "bitwarden.requests.pending",
  input: z.object({}).strict(),
  event: z.object({ agentIds: z.array(agentId) }).strict(),
});
export const denyRequest = defineRpc({
  name: "bitwarden.requests.deny",
  input: z.object({ agentId, requestId: z.uuid() }).strict(),
  output: z.object({ denied: z.boolean() }),
});
export const approve = defineRpc({
  name: "bitwarden.approvals.add",
  input: selection.extend({ agentId, revision, requestId: z.uuid().optional() }).strict(),
  output: z.object({ expiresAt: z.number() }),
});
export const approveResearch = defineRpc({
  name: "bitwarden.research.approve",
  input: z.object({ agentId, revision, requestId: z.uuid() }).strict(),
  output: z.object({ expiresAt: z.number() }),
});
export const revoke = defineRpc({
  name: "bitwarden.approvals.revoke",
  input: selection.extend({ agentId, research: z.literal(true).optional() }).strict(),
  output: z.object({ revoked: z.boolean() }),
});

export const beginMachineToken = defineRpc({
  name: "bitwarden.machine-token.begin",
  input: z.object({}).strict(),
  output: ticketSchema,
});
export const saveMachineToken = defineRpc({
  name: "bitwarden.machine-token.save",
  input: z.object({ ticketId: z.string().uuid(), envelope: envelopeSchema }).strict(),
  output: z.object({ accessible: z.number().int(), secrets: secretRows }).strict(),
});
