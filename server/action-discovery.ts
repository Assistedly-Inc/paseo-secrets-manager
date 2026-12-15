import { z } from "zod";
import { firecrawlQueryMaxLength } from "../shared/action-inputs.js";
import { secretId } from "../shared/contracts.js";
import { serviceNameForUrl } from "../shared/service-name.js";
import { credentialIds, requiresQuery, type Action } from "./http-action.js";

export const discoveryInput = z
  .object({
    lookup: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .refine((value) => /[\p{L}\p{N}]/u.test(value) && !/[\p{Cc}\p{Cf}]/u.test(value)),
    secretId: secretId.optional(),
  })
  .strict();
export type DiscoveryInput = z.output<typeof discoveryInput>;

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function matchScore(fields: readonly string[], lookup: string) {
  if (fields.includes(lookup)) return 2;
  return fields.some((field) => ` ${field} `.includes(` ${lookup} `)) ? 1 : 0;
}

function description(target: Action) {
  if (target.description) return target.description;
  switch (target.auth.type) {
    case "firecrawl-search":
      return requiresQuery(target)
        ? "Search the web with a query you supply. May use credits."
        : "Run a preset web search. May use credits.";
    case "dataforseo-keyword-overview":
      return "Look up preset keyword metrics. May incur charges.";
    case "cloudflare-worker-secret":
      return "Update a configured Cloudflare Worker secret.";
    default:
      return target.method === "GET" || target.method === "HEAD"
        ? "Run a configured read-only request."
        : "Run a configured request that may change live data.";
  }
}

/** Secret names can match an eligible capability, but never appear in agent results. */
export function discoverActions(
  actions: Record<string, Action>,
  metadata: ReadonlyMap<string, string>,
  input: DiscoveryInput,
) {
  const lookup = normalize(input.lookup);
  const parsed = secretId.safeParse(input.lookup);
  const lookupId = parsed.success ? parsed.data : null;
  const matches = lookup
    ? Object.entries(actions).flatMap(([action, target]) => {
        const ids = credentialIds(target);
        if (
          !ids.every((id) => metadata.has(id)) ||
          (input.secretId && !ids.includes(input.secretId)) ||
          (lookupId && !ids.includes(lookupId)) ||
          (lookupId && input.secretId && input.secretId !== lookupId)
        )
          return [];
        const service = serviceNameForUrl(target.url);
        const fields = [
          action,
          service,
          ...(target.aliases ?? []),
          ...ids.map((id) => metadata.get(id) ?? ""),
        ].map(normalize);
        const score = lookupId ? 2 : matchScore(fields, lookup);
        return score ? [{ score, action, target, service }] : [];
      })
    : [];
  matches.sort((a, b) => b.score - a.score || a.action.localeCompare(b.action));
  const limit = 10;
  return {
    matches: matches.slice(0, limit).map(({ action, target, service }) => ({
      action,
      service,
      method: target.method,
      description: description(target),
      inputs: requiresQuery(target)
        ? [{ name: "query", type: "string", required: true, maxLength: firecrawlQueryMaxLength }]
        : [],
    })),
    truncated: matches.length > limit,
  };
}
