import { expect, test } from "vitest";
import {
  appendSecretId,
  matchingSecrets,
  replaceMention,
  trailingMention,
  secretButtonRows,
} from "../client/secret-refs.js";

const firecrawl = { name: "Firecrawl API key", secretId: "07fa3545-e43b-41c3-9df1-8259ee5344eb" };
const github = { name: "GitHub", secretId: "a33ffcb5-3534-4a2d-9e4f-adac6e29ce47" };

test("search finds accessible credentials by name or ID without action configuration", () => {
  expect(matchingSecrets([github, firecrawl], "  FIRECRAWL ")).toEqual([firecrawl]);
  expect(matchingSecrets([github, firecrawl], "5344EB")).toEqual([firecrawl]);
});

test("an @ suggestion replaces only the trailing query and inserts a labeled ID, not the record name", () => {
  const draft = "Use @file for context. Then use @Firecrawl";
  expect(trailingMention("@")).toEqual({ query: "", start: 0 });
  expect(trailingMention(draft)?.query).toBe("Firecrawl");
  expect(replaceMention(draft, draft, firecrawl.secretId)).toBe(
    `Use @file for context. Then use Bitwarden secret ID: ${firecrawl.secretId} `,
  );
  expect(replaceMention(`${draft} updated`, draft, firecrawl.secretId)).toBeNull();
  expect(replaceMention(draft, draft, firecrawl.name)).toBeNull();
  expect(appendSecretId("Use this record:", firecrawl.name)).toBeNull();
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

const search = {
  action: "search",
  secretId: firecrawl.secretId,
  credentialIds: [firecrawl.secretId],
};
const check = {
  action: "check",
  secretId: github.secretId,
  credentialIds: [github.secretId, firecrawl.secretId],
};
const cloudflare = {
  name: "Cloudflare read token",
  secretId: "82b1a821-b922-429f-9129-be6fbea4dc7d",
};
const catalog = { secrets: [cloudflare, firecrawl, github], entries: [search, check] };

test("secret buttons show names by default, including credentials without an action", () => {
  expect(secretButtonRows(catalog, [], undefined, "")).toEqual([
    { secret: cloudflare, available: [], active: [], requested: false, configured: false },
    {
      secret: firecrawl,
      available: [search, check],
      active: [],
      requested: false,
      configured: true,
    },
    { secret: github, available: [check], active: [], requested: false, configured: true },
  ]);
  expect(
    secretButtonRows(catalog, [], undefined, "  CLOUDflare  ").map((row) => row.secret),
  ).toEqual([cloudflare]);
  expect(
    secretButtonRows(catalog, [], undefined, github.secretId).map((row) => row.secret),
  ).toEqual([github]);
});

test("secret rows narrow as a search is typed and return when it is cleared", () => {
  const names = (query: string) =>
    secretButtonRows(catalog, [], undefined, query).map(({ secret }) => secret.name);
  expect(names("t")).toEqual([cloudflare.name, github.name]);
  expect(names("tok")).toEqual([cloudflare.name]);
  expect(names("token")).toEqual([cloudflare.name]);
  expect(names("tokenx")).toEqual([]);
  expect(names("")).toEqual([cloudflare.name, firecrawl.name, github.name]);
});

test("an unconfigured secret can be found by ID and its labeled ID appended without replacing text", () => {
  const [row] = secretButtonRows({ ...catalog, entries: [] }, [], undefined, "BEA4DC7D");
  expect(row.secret).toEqual(cloudflare);
  expect(row.configured).toBe(false);
  expect(appendSecretId("Use this record:", row.secret.secretId)).toBe(
    `Use this record: Bitwarden secret ID: ${cloudflare.secretId}`,
  );
});

test("a manual approval counts as on; pending actions and used approvals cannot be turned on again from the secret row", () => {
  expect(secretButtonRows(catalog, [search], check.action, "firecrawl")).toEqual([
    { secret: firecrawl, available: [], active: [search], requested: true, configured: true },
  ]);
  expect(secretButtonRows(catalog, [{ ...search, used: true }], undefined, "firecrawl")).toEqual([
    { secret: firecrawl, available: [check], active: [], requested: false, configured: true },
  ]);
  expect(
    secretButtonRows(catalog, [{ ...search, secretId: github.secretId }], undefined, "firecrawl")[0]
      .available,
  ).toEqual([search, check]);
});

test("row off control targets every unused action with its original credential ID", () => {
  const [row] = secretButtonRows(catalog, [search, check], search.action, "firecrawl");
  expect(row.active).toEqual([search, check]);
  expect(row.requested).toBe(true);
  expect(row.available).toEqual([]);
});

test("most recently used secrets come first; search preserves that order", () => {
  const recent = [github.secretId, firecrawl.secretId];
  const ids = (query: string) =>
    secretButtonRows(catalog, [], undefined, query, recent).map(({ secret }) => secret.secretId);
  expect(ids("")).toEqual([github.secretId, firecrawl.secretId, cloudflare.secretId]);
  expect(ids("a")).toEqual([github.secretId, firecrawl.secretId, cloudflare.secretId]);
  expect(ids("firecrawl")).toEqual([firecrawl.secretId]);
  expect(catalog.secrets).toEqual([cloudflare, firecrawl, github]);
});

test("an empty draft still identifies the UUID as a Bitwarden secret ID", () => {
  expect(appendSecretId("", cloudflare.secretId)).toBe(
    `Bitwarden secret ID: ${cloudflare.secretId}`,
  );
  expect(replaceMention("@Cloudflare", "@Cloudflare", cloudflare.secretId)).toBe(
    `Bitwarden secret ID: ${cloudflare.secretId} `,
  );
});
