import { serviceNames, type LoginProvider } from "../shared/services.js";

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

export function findSignInApps(available: readonly LoginProvider[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return popularApps;
  const more = available
    .filter((provider) => !popularApps.some((app) => app.provider === provider))
    .map((provider) => ({
      name: serviceNames[provider],
      provider,
      keywords: provider.startsWith("outlook-") ? "Microsoft" : undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...popularApps, ...more].filter(({ name, keywords }) => {
    const text = `${name} ${keywords ?? ""}`.toLowerCase();
    return terms.every((term) => text.includes(term));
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
