import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const picker = readFileSync(new URL("../client/picker.tsx", import.meta.url), "utf8");
const settings = readFileSync(new URL("../client/connect.tsx", import.meta.url), "utf8");
const tokenForm = readFileSync(new URL("../client/token-form.tsx", import.meta.url), "utf8");
const appSignIn = readFileSync(new URL("../client/app-sign-in.tsx", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

const manifest = JSON.parse(readFileSync(new URL("../paseo-plugin.json", import.meta.url), "utf8"));

test("the picker and manifest use the Vault title without changing the plugin ID", () => {
  expect(manifest).toMatchObject({ id: "bitwarden", name: "Passwords & Secrets Vault" });
  expect(picker).toContain("Passwords & Secrets Vault");
  expect(picker).not.toContain("Keep Passwords Secret");
  expect(readme).toMatch(/^# Passwords & Secrets Vault$/m);
});

test("search and service controls remain at the bottom of the picker", () => {
  const start = picker.indexOf("function Picker({");
  const end = picker.indexOf("function PickerModes", start);
  const content = picker.slice(start, end);
  const actions = content.indexOf("<ActionLists");
  const message = content.indexOf("{message ? (");
  const modes = content.indexOf("<PickerModes");
  const moreServices = content.indexOf("iconStrip");

  expect(actions).toBeGreaterThan(-1);
  expect(message).toBeGreaterThan(actions);
  expect(moreServices).toBeGreaterThan(message);
  expect(modes).toBeGreaterThan(moreServices);
});

test("the connected Bitwarden picker autofocuses its secret search", () => {
  expect(picker).toMatch(
    /\{secretCount !== null && \(\s*<TextInput\s+autoFocus\s+accessibilityLabel="Search Bitwarden secrets by name or ID"/,
  );
});

test("Connect Bitwarden replaces the picker with the setup form, without a nested scroll", () => {
  const start = picker.indexOf("function Picker({");
  const end = picker.indexOf("function PickerModes", start);
  const content = picker.slice(start, end);

  expect(content).toMatch(
    /\{editingToken \? \(\s*<InlineMachineTokenForm[\s\S]*?\/>\s*\) : \(\s*<>/,
  );
  expect(content).toContain("setEditingToken(true)");
  expect(content).not.toContain("<ScrollView");
  expect(picker.slice(end, picker.indexOf("function BitwardenSearch", end))).toContain(
    "onPress={onConnect}",
  );
});

test("disconnected Bitwarden surfaces show Connect rather than Retry, even after a load error", () => {
  for (const surface of [picker, settings]) {
    expect(surface).toContain('="Connect Bitwarden"');
    expect(surface).not.toMatch(/retry connection/i);
  }
  expect(picker).toContain("Could not read your Bitwarden connection.");
  expect(settings).toContain("Could not load secrets for this session.");
  expect(settings).toContain('title="Refresh"');
});

test("token form stays within panel width and retains the settings dialog", () => {
  expect(tokenForm).toContain("export function MachineTokenDialog(props: TokenDialogProps)");
  expect(tokenForm).toContain("export function InlineMachineTokenForm(props: TokenDialogProps)");
  expect(tokenForm).toContain("function MachineTokenForm");
  expect(tokenForm).toContain("inline = false");
  expect(tokenForm).toContain("if (inline)");
  expect(tokenForm).toContain("2. Paste your access token");
  expect(tokenForm).toContain("secureTextEntry");
  expect(tokenForm).toContain("onFocus={() => setFocused(true)}");
  expect(tokenForm).toContain('width: "100%"');
  expect(tokenForm).toContain('maxWidth: "100%"');
  expect(tokenForm).toContain("minWidth: 0");
  expect(tokenForm).toContain("flexShrink: 1");
  expect(tokenForm).not.toContain("flex: 1, minWidth: 180");
});

test("Google sign-in keeps its capabilities without the app sign-in heading", () => {
  expect(appSignIn).not.toContain("{label} app sign-in");
  expect(appSignIn).not.toContain("Google app sign-in");
  expect(appSignIn).toContain("placeholder={`Search ${label} apps`}");
  expect(appSignIn).toContain("onAuthenticate(route.provider)");
  expect(appSignIn).toContain("signIn({ app: route.app, checkOnly })");
  expect(picker).toContain("<SpreadsheetShortcut");
});

test("token submission waits for an acknowledged Bitwarden session", () => {
  expect(tokenForm).toMatch(/useSubscription\(\s*pendingRequests,/);
  expect(tokenForm).toContain('const sessionReady = sessionStatus === "live";');
  expect(tokenForm).toContain("const goDisabled = busy || !hasToken || !sessionReady;");
  expect(tokenForm).toMatch(/async function connect\(\) \{\s*if \(!sessionReady \|\|/);
  expect(tokenForm).toContain("onSubmitEditing={connect}");
});
