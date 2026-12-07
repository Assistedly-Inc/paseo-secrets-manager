import { z } from "zod";

/** DataForSEO Labs keyword overview, live endpoint. The body is built here, never by an agent. */
export const keywordOverviewUrl =
  "https://api.dataforseo.com/v3/dataforseo_labs/google/keyword_overview/live";

/** United States, English. */
export const keywordOverviewLocation = 2840;
export const keywordOverviewLanguage = "en";

/** Fixed batch: home health scheduling compared with voice-led agency operations. */
export const keywordOverviewKeywords = [
  "home health scheduling software",
  "home health care scheduling software",
  "home health agency scheduling software",
  "home care scheduling software",
  "home health scheduling app",
  "home health scheduling system",
  "voice ai for home health",
  "ai voice agent home health",
  "ai phone answering for home care",
  "ai receptionist for home care",
  "home care answering service",
  "home health answering service",
] as const;

export function keywordOverviewRequest() {
  return JSON.stringify([
    {
      keywords: [...keywordOverviewKeywords],
      location_code: keywordOverviewLocation,
      language_code: keywordOverviewLanguage,
    },
  ]);
}

const maxBytes = 256 * 1024;
const successCode = 20000;
const responseSchema = z.object({
  status_code: z.literal(successCode),
  tasks: z.tuple([
    z.object({
      status_code: z.literal(successCode),
      result: z.tuple([
        z.object({
          items: z
            .array(
              z.object({
                keyword: z.string().max(200),
                keyword_info: z
                  .object({ search_volume: z.number().int().nonnegative().nullable().optional() })
                  .nullish(),
              }),
            )
            .max(100),
        }),
      ]),
    }),
  ]),
});

async function readBounded(response: Response) {
  if (!response.body) throw new Error("Missing keyword response");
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
      if (offset + chunk.value.byteLength > maxBytes) throw new Error("Keyword response too large");
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } finally {
    if (!complete) await reader.cancel();
    reader.releaseLock();
  }
}

/** Return only locally configured keywords and bounded numeric fields, not provider text. */
export async function summarizeKeywordOverview(response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status };
  }
  const parsed = responseSchema.safeParse(await readBounded(response));
  if (!parsed.success)
    return {
      status: response.status,
      error: "DataForSEO did not return a successful keyword result.",
    };
  const items = parsed.data.tasks[0].result[0].items;
  return {
    status: response.status,
    keywords: keywordOverviewKeywords.map((keyword) => ({
      keyword,
      searchVolume:
        items.find((item) => item.keyword.toLowerCase() === keyword)?.keyword_info?.search_volume ??
        null,
    })),
  };
}
