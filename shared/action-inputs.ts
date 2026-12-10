import { z } from "zod";

export const firecrawlQueryMaxLength = 500;
export const firecrawlQuery = z
  .string()
  .trim()
  .min(1)
  .max(firecrawlQueryMaxLength)
  .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value));

export const actionInputs = z.object({ query: firecrawlQuery }).strict();
export type ActionInputs = Readonly<z.output<typeof actionInputs>>;
