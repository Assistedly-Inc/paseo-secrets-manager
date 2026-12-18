import { z } from "zod";

export const zapierAppName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{N} .+&()-]+$/u);

export const zapierSignInInput = z
  .object({ app: zapierAppName, checkOnly: z.boolean().optional() })
  .strict();

export const zapierSignInResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("consent_required"), service: zapierAppName, url: z.url() }),
  z.object({ status: z.literal("already_connected"), service: zapierAppName }),
  z.object({ status: z.literal("not_connected"), service: zapierAppName }),
  z.object({ status: z.literal("choose_app"), options: z.array(zapierAppName).min(1).max(8) }),
  z.object({ status: z.literal("not_found") }),
  z.object({ status: z.literal("not_configured") }),
  z.object({ status: z.literal("unavailable") }),
]);
