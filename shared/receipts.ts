import { z } from "zod";

export const actionName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const identityId = z.string().min(1).max(128);
export const receiptScope = z
  .object({ agentId: identityId, workspaceId: identityId.nullable() })
  .strict();
export type ReceiptScope = z.output<typeof receiptScope>;

export const receiptService = z.enum([
  "Cloudflare",
  "DataForSEO",
  "Firecrawl",
  "GitHub",
  "Google",
  "Custom HTTPS service",
]);
export type ReceiptService = z.output<typeof receiptService>;
const outcome = z.union([
  z.enum(["denied", "expired", "cancelled", "not-sent", "no-result"]),
  z.number().int().min(100).max(599),
]);
export const receipt = z
  .object({
    id: z.uuid(),
    action: actionName,
    service: receiptService,
    at: z.number().int().min(0).max(8_640_000_000_000_000),
    outcome,
  })
  .strict();
export type Receipt = z.output<typeof receipt>;
export const chatReceiptLimit = 20;
