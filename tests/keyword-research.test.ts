import { expect, test, vi } from "vitest";
import { actionSchema, makeRequest, summarizeResponse } from "../server/http-action.js";
import { keywordOverviewKeywords, keywordOverviewUrl } from "../server/keyword-research.js";

const passwordId = "07fa3545-e43b-41c3-9df1-8259ee5344eb";
const loginId = "a33ffcb5-3534-4a2d-9e4f-adac6e29ce47";
const config = {
  secretId: passwordId,
  url: keywordOverviewUrl,
  method: "POST",
  auth: { type: "dataforseo-keyword-overview", usernameSecretId: loginId },
};

test("DataForSEO accepts only the fixed endpoint and builds the approved batch", async () => {
  const action = actionSchema.parse(config);
  for (const invalid of [
    { ...config, url: `${config.url}?other=1` },
    { ...config, method: "GET" },
    { ...config, body: [] },
    { ...config, secretId: loginId },
  ]) {
    expect(actionSchema.safeParse(invalid).success).toBe(false);
  }
  const read = vi.fn(async (id: string) => (id === loginId ? "login" : "password"));
  const request = await makeRequest(action, read);
  expect(request).toMatchObject({
    method: "POST",
    headers: { Authorization: "Basic bG9naW46cGFzc3dvcmQ=", "Content-Type": "application/json" },
  });
  expect(JSON.parse(request.body!)).toEqual([
    { keywords: keywordOverviewKeywords, location_code: 2840, language_code: "en" },
  ]);
});

test("DataForSEO releases only batch keywords and numeric volumes, and reports provider errors", async () => {
  const action = actionSchema.parse(config);
  const result = await summarizeResponse(
    Response.json({
      status_code: 20000,
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              items: [
                {
                  keyword: keywordOverviewKeywords[0].toUpperCase(),
                  keyword_info: { search_volume: 0, cpc: 10, extra: "provider echo" },
                },
                { keyword: "provider echo", keyword_info: { search_volume: 10 } },
                { keyword: keywordOverviewKeywords[1], keyword_info: null },
              ],
            },
          ],
        },
      ],
    }),
    action,
  );
  expect(result).toEqual({
    status: 200,
    keywords: keywordOverviewKeywords.map((keyword, i) => ({
      keyword,
      searchVolume: i === 0 ? 0 : null,
    })),
  });
  expect(
    await summarizeResponse(
      Response.json({ status_code: 20000, tasks: [{ status_code: 40501, result: null }] }),
      action,
    ),
  ).toEqual({ status: 200, error: "DataForSEO did not return a successful keyword result." });
});
