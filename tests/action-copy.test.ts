import { expect, test } from "vitest";
import { actionDescription, actionTitle } from "../client/action-copy.js";

test("Firecrawl displays an example rather than the configured search text", () => {
  const entry = {
    url: "https://api.firecrawl.dev/v2/search",
    method: "POST",
    auth: "firecrawl-search",
    query: "Private configured search",
  };
  expect(actionTitle(entry)).toBe("Firecrawl");
  expect(actionDescription(entry)).toBe(
    'Uses Firecrawl credits to search, such as: "Find Paseo secrets plugins that use Bitwarden"',
  );
});

test("known and arbitrary HTTPS providers get readable, destination-derived summaries", () => {
  const entry = {
    url: "https://analyticsdata.googleapis.com/v1beta",
    method: "GET",
    auth: "bearer",
  };
  expect(actionTitle(entry)).toBe("Google");
  expect(actionDescription(entry)).toBe("Checks Google using your saved credential.");
  const other = { ...entry, url: "https://api.example.test/v1/actions", method: "POST" };
  expect(actionTitle(other)).toBe("api.example.test");
  expect(actionDescription(other)).toBe(
    "Sends a request to api.example.test that may change live data.",
  );
});
