import { expect, test } from "vitest";
import { appendServiceName } from "../client/service-draft.js";
import { chatPreferences } from "../shared/preferences.js";
import { loginProvider } from "../shared/services.js";

test.each([
  ["  Gmail  ", "gmail"],
  ["Google", "gmail"],
  ["Google OAuth Token", "gmail"],
  ["Google Gmail", "gmail"],
  ["GOOGLE_DRIVE_ACCESS_TOKEN", "google-drive"],
  ["Google Docs", "google-docs"],
  ["Google Search Console OAuth", "google-search-console"],
  ["Google Workspace Admin", "google-admin"],
  ["Google Cloud Service Account", null],
  ["Google Ads", null],
  ["https://accounts.google.com", null],
  ["GITHUB_TOKEN", "github"],
  ["GitHub OAuth", "github"],
  ["GitHub Backup", null],
  ["https://github.com", null],
  ["Other_GMAIL", null],
])("maps only recognized service names: %s", (name, provider) => {
  expect(loginProvider(name)).toBe(provider);
});

test("only appends the service name and preserves the draft", () => {
  expect(appendServiceName("", "Gmail")).toBe("Gmail");
  expect(appendServiceName("Summarize this using", "Gmail")).toBe("Summarize this using Gmail");
  expect(appendServiceName("For this task:\n", "GitHub")).toBe("For this task:\nGitHub");
});

test("automatic insertion is opt-in and stored on this device", () => {
  expect(chatPreferences.scope).toBe("device");
  expect(chatPreferences.schema.parse({})).toEqual({ autoPasteService: false });
});
