import { BlockList, isIP } from "node:net";
import { z } from "zod";
import type { ResearchInput } from "../shared/contracts.js";
import {
  containsCredential,
  firecrawlResultLimit,
  firecrawlSearchUrl,
  readBounded,
  summarizeSearch,
} from "./firecrawl-search.js";

const scrapeUrl = "https://api.firecrawl.dev/v2/scrape";
export const researchAction = "firecrawl-research";
const pageLimit = 12_000;
const pageSchema = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: z.string(),
    metadata: z.object({ url: z.string(), sourceURL: z.string().optional() }),
  }),
});

const nonPublicIpv4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  nonPublicIpv4.addSubnet(address, prefix);

const nonPublicSuffix =
  /\.(?:localhost|local|localdomain|internal|private|lan|home|corp|intranet|onion|test|invalid|example|alt|arpa)$/;

// This is a lexical guard. Firecrawl, not the daemon, resolves and fetches the page.
export function publicPageUrl(value: string) {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (
    !authority ||
    authority.includes("@") ||
    /[\\\s#\p{Cc}\p{Cf}]/u.test(value) ||
    value.length > 2048
  )
    return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  const host = url.hostname.replace(/\.$/, "");
  // Reject IPv6 literals altogether (including mapped, NAT64 and scoped addresses).
  if (host.startsWith("[") || (url.port && url.port !== "80" && url.port !== "443")) return;
  if (isIP(host) === 4) return !nonPublicIpv4.check(host) ? url.href : undefined;
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host) ||
    nonPublicSuffix.test(host)
  )
    return;
  return url.href;
}

export function researchValue(input: ResearchInput) {
  return input.operation === "search" ? input.query : input.url;
}

export function researchRequest(input: ResearchInput, credential: string) {
  if (!/^[\x21-\x7e]+$/.test(credential)) throw new Error("Invalid Firecrawl key");
  const headers = { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" };
  return input.operation === "search"
    ? {
        endpoint: firecrawlSearchUrl,
        headers,
        body: { query: input.query, limit: firecrawlResultLimit, sources: ["web"] },
      }
    : {
        endpoint: scrapeUrl,
        headers,
        body: {
          url: input.url,
          formats: ["markdown"],
          onlyMainContent: true,
          timeout: 15_000,
          storeInCache: false,
        },
      };
}

export async function summarizeResearch(
  response: Response,
  input: ResearchInput,
  credential: string,
) {
  const untrusted = true;
  if (input.operation === "search")
    return { ...(await summarizeSearch(response, credential, publicPageUrl)), untrusted };
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status, untrusted };
  }
  const { markdown, metadata } = pageSchema.parse(await readBounded(response)).data;
  const approved = publicPageUrl(input.url);
  if (
    !approved ||
    publicPageUrl(metadata.url) !== approved ||
    (metadata.sourceURL !== undefined && publicPageUrl(metadata.sourceURL) !== approved)
  )
    throw new Error("Unconfirmed page URL");
  // Check before and after cleanup/truncation so removals cannot expose a credential.
  const content = markdown
    .slice(0, pageLimit)
    .replace(/[\p{Cc}\p{Cf}]/gu, (char) => (/[\r\n\t]/.test(char) ? char : " "));
  if (containsCredential(markdown, credential) || containsCredential(content, credential))
    return { status: response.status, untrusted, contentWithheld: true };
  return {
    status: response.status,
    untrusted,
    markdown: content,
    truncated: markdown.length > pageLimit,
  };
}
