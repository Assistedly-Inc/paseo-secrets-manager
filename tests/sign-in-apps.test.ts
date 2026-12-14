import { expect, test } from "vitest";
import { findSignInApps, popularApps, routeSignInApp } from "../client/sign-in-apps.js";
import { appIcons } from "../client/sign-in-icons.js";
import type { LoginProvider } from "../shared/services.js";

const available: readonly LoginProvider[] = ["outlook-mail", "microsoft-word", "github", "gmail"];
const names = (query: string) => findSignInApps(available, query).map(({ name }) => name);

test("shows a stable shortlist with local provider icons before searching", () => {
  expect(findSignInApps([], " ")).toEqual(popularApps);
  expect(names("").slice(0, 3)).toEqual(["Google Sheets", "Gmail", "Slack"]);
  expect(names("")).toContain("Microsoft Outlook");
  for (const app of popularApps) expect(appIcons[app.name]).toMatch(/^data:image\/png;base64,/);
});

test("searches by app or brand, adding only OneCLI apps advertised by the host", () => {
  expect(names(" microsoft ")).toEqual(["Microsoft Outlook", "Microsoft Word"]);
  expect(names("outlook MICROSOFT")).toEqual(["Microsoft Outlook"]);
  expect(names("Google email")).toEqual(["Gmail"]);
  expect(names("GitHub")).toEqual(["GitHub"]);
  expect(names("Dropbox")).toEqual([]);
});

test("chooses one route before starting consent; prefers configured Zapier for popular apps", () => {
  const outlook = findSignInApps(available, "microsoft outlook")[0];
  expect(routeSignInApp(outlook, available, true)).toEqual({
    kind: "zapier",
    app: "Microsoft Outlook",
  });
  expect(routeSignInApp(outlook, available, false)).toEqual({
    kind: "onecli",
    provider: "outlook-mail",
  });
  expect(routeSignInApp(outlook, [], false)).toEqual({ kind: "zapier", app: "Microsoft Outlook" });
  expect(routeSignInApp({ name: "GitHub", provider: "github" }, available, true)).toEqual({
    kind: "onecli",
    provider: "github",
  });
  expect(routeSignInApp({ name: "GitHub" }, available, true)).toEqual({
    kind: "zapier",
    app: "GitHub",
  });
});
