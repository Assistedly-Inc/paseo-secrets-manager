import { serviceNames, type LoginProvider } from "../shared/services.js";
import { serviceStripIcons } from "./sign-in-icons.js";

export type SignInSuite = "google" | "microsoft" | "other";

export const signInSuiteLabels = {
  google: "Google",
  microsoft: "Microsoft",
  other: "Other",
} satisfies Record<SignInSuite, string>;

export interface SignInApp {
  name: string;
  provider?: LoginProvider;
  keywords?: string;
}
export type SignInRoute =
  | { kind: "zapier"; app: string }
  | { kind: "onecli"; provider: LoginProvider };

// Shortlist from Zapier's Most Popular directory (found via Firecrawl, 2026-12-14).
// Omit some entries to show a mix of workspace suites and team tools above the fold.
export const popularApps: readonly SignInApp[] = [
  { name: "Google Sheets", provider: "google-sheets" },
  { name: "Gmail", provider: "gmail", keywords: "Google email" },
  { name: "Slack" },
  { name: "Google Calendar", provider: "google-calendar" },
  { name: "Google Drive", provider: "google-drive" },
  { name: "HubSpot", provider: "hubspot" },
  { name: "Notion", provider: "notion" },
  { name: "Microsoft Outlook", provider: "outlook-mail", keywords: "Outlook Mail email" },
];

function appSuite(provider: LoginProvider | undefined): SignInSuite {
  if (!provider) return "other";
  if (provider.startsWith("google-") || provider === "gmail" || provider === "youtube") {
    return "google";
  }
  if (provider.startsWith("microsoft-") || provider.startsWith("outlook-")) return "microsoft";
  return "other";
}

export function findSuiteApps(
  suite: SignInSuite,
  available: readonly LoginProvider[],
  query: string,
  zapierConfigured: boolean,
) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const featured = popularApps.filter(
    ({ provider }) =>
      appSuite(provider) === suite &&
      (zapierConfigured || (provider !== undefined && available.includes(provider))),
  );
  const more = available
    .filter(
      (provider) =>
        appSuite(provider) === suite && !featured.some((app) => app.provider === provider),
    )
    .map((provider) => ({ name: serviceNames[provider], provider, keywords: undefined }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...featured, ...more].filter(({ name, keywords }) => {
    const text = `${suite} ${name} ${keywords ?? ""}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

// Keep leading services first, without substituting initials for missing brand marks.
export function findLeadingServiceApps(
  available: readonly LoginProvider[],
  zapierConfigured: boolean,
) {
  const apps = findSuiteApps("other", available, "", zapierConfigured);
  return Object.keys(serviceStripIcons).flatMap((name) => {
    const app = apps.find((entry) => entry.name === name);
    return app && serviceStripIcons[name] ? [app] : [];
  });
}

// Pick before making a consent request. Never switch providers after an error.
export function routeSignInApp(
  app: SignInApp,
  available: readonly LoginProvider[],
  zapierConfigured: boolean,
): SignInRoute {
  const popular = popularApps.some(({ name }) => name === app.name);
  if (app.provider && available.includes(app.provider) && (!popular || !zapierConfigured)) {
    return { kind: "onecli", provider: app.provider };
  }
  return { kind: "zapier", app: app.name };
}
