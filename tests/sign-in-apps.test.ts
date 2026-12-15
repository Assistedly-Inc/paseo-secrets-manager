import { expect, test } from "vitest";
import {
  findLeadingServiceApps,
  findSuiteApps,
  popularApps,
  routeSignInApp,
} from "../client/sign-in-apps.js";
import { appIcons, serviceStripIcons, suiteIcons } from "../client/sign-in-icons.js";
import type { LoginProvider } from "../shared/services.js";

const available: readonly LoginProvider[] = [
  "outlook-mail",
  "microsoft-word",
  "github",
  "gmail",
  "youtube",
  "outlook-calendar",
];

test("provides bundled provider marks and app icons", () => {
  for (const icon of Object.values(suiteIcons)) expect(icon).toMatch(/^data:image\/png;base64,/);
  for (const app of popularApps) expect(appIcons[app.name]).toMatch(/^data:image\/png;base64,/);
});

test("shows only the chosen suite and includes non-branded app names", () => {
  expect(findSuiteApps("google", available, "", false).map(({ name }) => name)).toEqual([
    "Gmail",
    "YouTube",
  ]);
  expect(
    findSuiteApps("microsoft", available, " Microsoft ", false).map(({ name }) => name),
  ).toEqual(["Microsoft Outlook", "Microsoft Word", "Outlook Calendar"]);
  expect(findSuiteApps("microsoft", available, "gmail", true)).toEqual([]);
  expect(findSuiteApps("google", available, "Google email", false).map(({ name }) => name)).toEqual(
    ["Gmail"],
  );
});

test("shows Zapier options only if configured and never falls back after consent", () => {
  expect(findSuiteApps("google", [], "", false)).toEqual([]);
  expect(findSuiteApps("google", [], "", true).map(({ name }) => name)).toEqual([
    "Google Sheets",
    "Gmail",
    "Google Calendar",
    "Google Drive",
  ]);
  const [outlook] = findSuiteApps("microsoft", available, "outlook mail", true);
  expect(routeSignInApp(outlook, available, true)).toEqual({
    kind: "zapier",
    app: "Microsoft Outlook",
  });
  expect(routeSignInApp(outlook, available, false)).toEqual({
    kind: "onecli",
    provider: "outlook-mail",
  });
  const [word] = findSuiteApps("microsoft", available, "word", true);
  expect(routeSignInApp(word, available, true)).toEqual({
    kind: "onecli",
    provider: "microsoft-word",
  });
});

test("lists other services without duplicating Google or Microsoft apps", () => {
  expect(findSuiteApps("other", available, "", false).map(({ name }) => name)).toEqual(["GitHub"]);
  expect(findSuiteApps("other", available, "", true).map(({ name }) => name)).toEqual([
    "Slack",
    "HubSpot",
    "Notion",
    "GitHub",
  ]);
});

test("chevron shows leading available services with brand marks only", () => {
  const providers = ["supabase", "zoom", "notion", "github", "dropbox", "jira", "gmail"] as const;
  const names = findLeadingServiceApps(providers, true).map(({ name }) => name);
  expect(names).toEqual(["Slack", "HubSpot", "Notion", "GitHub", "Dropbox", "Zoom", "Jira"]);
  for (const name of names) expect(serviceStripIcons[name]).toMatch(/^data:image\/png;base64,/);
  expect(findLeadingServiceApps(providers, false).map(({ name }) => name)).toEqual([
    "Notion",
    "GitHub",
    "Dropbox",
    "Zoom",
    "Jira",
  ]);
  expect(findLeadingServiceApps(["supabase"], false)).toEqual([]);
});
