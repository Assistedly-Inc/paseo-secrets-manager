import { readFileSync, readdirSync } from "node:fs";
import type { ReactElement } from "react";
import { expect, test, vi } from "vitest";
import { SecretIdLink } from "../client/secret-id-link.js";
import { appendSecretId, replaceMention } from "../client/secret-refs.js";

vi.mock("react-native", () => ({ Pressable: "Pressable", Text: "Text" }));

const id = "07fa3545-e43b-41c3-9df1-8259ee5344eb";
const name = "Firecrawl API credential";

function recordLink(value: string, compact = false) {
  const addToDraft = vi.fn();
  const element = SecretIdLink({
    name,
    id: value,
    color: "blue",
    disabled: false,
    onAddId: addToDraft,
    compact,
  }) as ReactElement<{
    children: string | ReactElement<{ children: string }>;
    onPress?: () => void;
  }>;
  return { element, addToDraft };
}

test("approval links display and pass the UUID, not the vault label", () => {
  const { element, addToDraft } = recordLink(id);
  expect(element.props.children).toMatchObject({ props: { children: id } });
  element.props.onPress?.();
  expect(addToDraft).toHaveBeenCalledExactlyOnceWith(id);
});

test("compact search results may show the vault label but still pass only the UUID", () => {
  const { element, addToDraft } = recordLink(id, true);
  expect(element.props.children).toMatchObject({ props: { children: name } });
  element.props.onPress?.();
  expect(addToDraft).toHaveBeenCalledExactlyOnceWith(id);
});

test.each(["", name, "not-a-uuid"])("invalid record %j cannot be inserted", (invalid) => {
  const { element, addToDraft } = recordLink(invalid);
  expect(element.props.children).toBe("Bitwarden record ID unavailable");
  expect(element.props.onPress).toBeUndefined();
  expect(addToDraft).not.toHaveBeenCalled();
  expect(appendSecretId("Use", invalid)).toBeNull();
  expect(replaceMention("Use @fire", "Use @fire", invalid)).toBeNull();
});

test("all insertions preserve the exact Bitwarden Secrets ID prefix and existing text", () => {
  expect(appendSecretId("", id)).toBe(`Bitwarden Secrets ID ${id}`);
  expect(appendSecretId("Use", id)).toBe(`Use Bitwarden Secrets ID ${id}`);
  expect(appendSecretId("Use:\n", id)).toBe(`Use:\nBitwarden Secrets ID ${id}`);
  expect(replaceMention("Use @fire", "Use @fire", id)).toBe(`Use Bitwarden Secrets ID ${id} `);
});

test("picker draft writes stay behind UUID validation and sign-in never inserts a label", () => {
  const client = new URL("../client/", import.meta.url);
  const picker = readFileSync(new URL("picker.tsx", client), "utf8");
  const mention = readFileSync(new URL("mention.tsx", client), "utf8");
  const draftWriters = readdirSync(client, { recursive: true })
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => /\bsetPrompt\b/.test(readFileSync(new URL(file, client), "utf8")))
    .sort();
  expect(draftWriters).toEqual(["mention.tsx", "picker.tsx"]);
  expect(picker.match(/\bsetPrompt\b/g)).toHaveLength(1);
  expect(mention.match(/\bsetPrompt\b/g)).toHaveLength(1);
  expect(picker).toMatch(
    /const next = appendSecretId\(composer.prompt, id\);\s*if \(next === null\) \{[^}]*return;\s*\}\s*try \{\s*composer.setPrompt\(next\)/,
  );
  expect(mention).toMatch(
    /const next = replaceMention\(composer.prompt, prompt, id\);\s*if \(next === null\) return;\s*composer.setPrompt\(next\)/,
  );
  expect(picker).not.toMatch(/autoPaste|offerService|addService|pasteService|firstSearchPrompt/);
  expect(picker).toMatch(
    /function draftFirstSecretId\(\) \{\s*if \(!firstEntry\) \{[^}]*return;\s*\}\s*addSecretId\(firstEntry.secretId\)/,
  );
  const firstActionGuide = readFileSync(new URL("first-action-guide.tsx", client), "utf8");
  expect(firstActionGuide).toContain("Add Firecrawl record ID to draft");
  expect(firstActionGuide).not.toContain("Add sample search to draft");
  const actionRow = readFileSync(new URL("action-row.tsx", client), "utf8");
  expect(actionRow).toMatch(/<SecretIdLink\s+name=\{entry.name\}\s+id=\{entry.secretId\}/);
  expect(picker).toMatch(/<SecretIdLink\s+id=\{approvedId\}/);
  expect(picker).toMatch(/<SecretIdLink\s+id=\{secretId\}/);
  expect(picker).toMatch(/setApprovedId\(secretId\)/);
});
