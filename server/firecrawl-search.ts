import { z } from "zod";

export const firecrawlSearchUrl = "https://api.firecrawl.dev/v2/search";
export const firecrawlResultLimit = 10;
export const firecrawlQuery = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value));

const maxBytes = 128 * 1024;
const responseSchema = z.object({
  success: z.literal(true),
  data: z.object({ web: z.array(z.unknown()).max(firecrawlResultLimit) }),
});
const hitSchema = z.object({
  url: z.string().max(2048),
  title: z.string().optional(),
  description: z.string().optional(),
});

async function readBounded(response: Response) {
  if (!response.body) throw new Error("Missing search response");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let offset = 0;
  let complete = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        complete = true;
        return JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset))) as unknown;
      }
      if (offset + chunk.value.byteLength > maxBytes) throw new Error("Search response too large");
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } finally {
    if (!complete) await reader.cancel();
    reader.releaseLock();
  }
}

function cleanText(value: string | undefined, limit: number) {
  return (value ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, limit);
}

function publicUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
  url.search = "";
  url.hash = "";
  return url.href;
}

export async function summarizeSearch(response: Response, credential: string) {
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status };
  }
  const data = responseSchema.parse(await readBounded(response)).data;
  const blocked = [credential, encodeURIComponent(credential)];
  const results = data.web.flatMap((entry) => {
    const hit = hitSchema.safeParse(entry);
    if (!hit.success) return [];
    const url = publicUrl(hit.data.url);
    if (!url) return [];
    const title = cleanText(hit.data.title, 180);
    const description = cleanText(hit.data.description, 400);
    if (
      [
        hit.data.url,
        hit.data.title ?? "",
        hit.data.description ?? "",
        url,
        title,
        description,
      ].some((field) => blocked.some((value) => field.includes(value)))
    )
      return [];
    return [{ url, title, description }];
  });
  return { status: response.status, results };
}
