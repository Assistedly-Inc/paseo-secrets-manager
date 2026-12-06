import { expect, test } from "vitest";
import {
  approvableActions,
  matchingSecrets,
  replaceMention,
  trailingMention,
  unconfiguredSecretMatches,
} from "../client/secret-refs.js";

const firecrawl = { name: "Firecrawl API key", secretId: "07fa3545-e43b-41c3-9df1-8259ee5344eb" };
const github = { name: "GitHub", secretId: "a33ffcb5-3534-4a2d-9e4f-adac6e29ce47" };

test("search finds accessible credentials by name or ID without action configuration", () => {
  expect(matchingSecrets([github, firecrawl], "  FIRECRAWL ")).toEqual([firecrawl]);
  expect(matchingSecrets([github, firecrawl], "5344EB")).toEqual([firecrawl]);
});

test("an @ suggestion replaces only the trailing query and inserts only the UUID", () => {
  const draft = "Use @file for context. Then use @Firecrawl";
  expect(trailingMention("@")).toEqual({ query: "", start: 0 });
  expect(trailingMention(draft)?.query).toBe("Firecrawl");
  expect(replaceMention(draft, draft, firecrawl.secretId)).toBe(
    `Use @file for context. Then use ${firecrawl.secretId} `,
  );
  expect(replaceMention(`${draft} updated`, draft, firecrawl.secretId)).toBeNull();
});

test("emails, paths, and mentions not at the end of a draft do not trigger search", () => {
  for (const prompt of [
    "person@example",
    "Use @src/index.ts",
    "@firecrawl ",
    "@firecrawl\n",
    "@firecrawl later",
  ]) {
    expect(trailingMention(prompt)).toBeNull();
  }
});

test("the composer action search uses secret names and keeps approved rows out of the results", () => {
  const firecrawlSearch = {
    action: "search",
    secretId: firecrawl.secretId,
    credentialIds: [firecrawl.secretId],
  };
  const check = {
    action: "check",
    secretId: github.secretId,
    credentialIds: [github.secretId, firecrawl.secretId],
  };
  const catalog = {
    secrets: [firecrawl, github, { name: "Unconfigured", secretId: "unconfigured" }],
    entries: [firecrawlSearch, check],
  };
  expect(approvableActions(catalog, [], "  FIRECRAWL  ")).toEqual([firecrawlSearch, check]);
  expect(approvableActions(catalog, [check], "")).toEqual([firecrawlSearch]);
  expect(approvableActions(catalog, [], github.secretId)).toEqual([]);
  expect(approvableActions(catalog, [], "Unconfigured")).toEqual([]);
});

test("unconfigured Cloudflare and other secrets are discoverable by name only", () => {
  const cloudflare = { name: "Cloudflare read token", secretId: "fixture-id", actions: [] };
  const configured = {
    name: "Cloudflare worker token",
    secretId: "worker-id",
    actions: ["deploy"],
  };
  const other = { ...github, actions: [] };
  const secrets = [cloudflare, configured, other];
  expect(unconfiguredSecretMatches(secrets, "  CLOUDFLARE ")).toEqual([cloudflare]);
  expect(unconfiguredSecretMatches(secrets, "github")).toEqual([other]);
  expect(unconfiguredSecretMatches(secrets, cloudflare.secretId)).toEqual([]);
  expect(unconfiguredSecretMatches(secrets, " ")).toEqual([]);
});
