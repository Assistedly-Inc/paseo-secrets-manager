import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const picker = readFileSync(new URL("../client/picker.tsx", import.meta.url), "utf8");
const tokenForm = readFileSync(new URL("../client/token-form.tsx", import.meta.url), "utf8");
const appSignIn = readFileSync(new URL("../client/app-sign-in.tsx", import.meta.url), "utf8");
const firstActionGuide = readFileSync(
  new URL("../client/first-action-guide.tsx", import.meta.url),
  "utf8",
);
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("Secrets picker uses approved Secret Pass branding", () => {
  expect(picker).toContain("Paseo Secret Pass");
  expect(picker).not.toContain("Keep Passwords Secret");
  expect(readme).toMatch(/^# Paseo Secret Pass$/m);
});

test("search and service controls remain at the bottom of the picker", () => {
  const start = picker.indexOf("function Picker({");
  const end = picker.indexOf("function PickerModes", start);
  const content = picker.slice(start, end);
  const actions = content.indexOf("<ActionLists");
  const message = content.indexOf("{message ? (");
  const modes = content.indexOf("<PickerModes");

  expect(actions).toBeGreaterThan(-1);
  expect(message).toBeGreaterThan(actions);
  expect(modes).toBeGreaterThan(message);
});

test("Connect Bitwarden expands into a bounded section below the toolbar", () => {
  const start = picker.indexOf("function PickerModes");
  const end = picker.indexOf("function BitwardenSearch", start);
  const modes = picker.slice(start, end);
  const toolbar = modes.indexOf('flexDirection: "row"');
  const expandedForm = modes.indexOf("<InlineMachineTokenForm");

  expect(modes).toContain("const [editingToken, setEditingToken] = useState(false)");
  expect(modes).toContain("setEditingToken(true)");
  expect(modes).toContain("{showConnect && !editingToken && (");
  expect(modes).toContain("{showConnect && editingToken && (");
  expect(toolbar).toBeGreaterThan(-1);
  expect(expandedForm).toBeGreaterThan(toolbar);
  expect(modes.lastIndexOf("</View>", expandedForm)).toBeGreaterThan(toolbar);
  expect(modes).toContain("maxHeight: 320");
  expect(modes).not.toMatch(/height:\s*editingToken|flexGrow:\s*editingToken/);
  expect(modes).not.toContain("const [tokenDialogOpen, setTokenDialogOpen]");
  expect(modes).not.toContain("<MachineTokenDialog");
});

test("token form stays within panel width and retains the settings dialog", () => {
  expect(tokenForm).toContain("export function MachineTokenDialog(props: TokenDialogProps)");
  expect(tokenForm).toContain("export function InlineMachineTokenForm(props: TokenDialogProps)");
  expect(tokenForm).toContain("function MachineTokenForm");
  expect(tokenForm).toContain("inline = false");
  expect(tokenForm).toContain("if (inline)");
  expect(tokenForm).toContain("onFocus={() => setFocused(true)}");
  expect(tokenForm).toContain('width: "100%"');
  expect(tokenForm).toContain('maxWidth: "100%"');
  expect(tokenForm).toContain("minWidth: 0");
  expect(tokenForm).toContain("flexShrink: 1");
  expect(tokenForm).not.toContain("flex: 1, minWidth: 180");
});

test("playing demo uses the approved Get Started label", () => {
  expect(firstActionGuide).toContain('playing ? "Get Started" : "Play demo"');
  expect(firstActionGuide).not.toContain("Stop demo");
});

test("Google sign-in keeps its capabilities without the app sign-in heading", () => {
  expect(appSignIn).not.toContain("{label} app sign-in");
  expect(appSignIn).not.toContain("Google app sign-in");
  expect(appSignIn).toContain("placeholder={`Search ${label} apps`}");
  expect(appSignIn).toContain("onAuthenticate(route.provider)");
  expect(appSignIn).toContain("signIn({ app: route.app, checkOnly })");
  expect(picker).toContain("<SpreadsheetShortcut");
});
