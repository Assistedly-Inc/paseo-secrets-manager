export const defineRpc = (spec) => spec;
export const defineSubscription = (spec) => spec;
export const defineSettings = (spec) => spec;
export const useSettings = () => ({ status: "ready", values: { autoPasteService: false } });
export const useSubscription = () => {};
export const openExternalUrl = async (url) => window.fixtureLinks.push(url);
window.fixtureLinks = [];
window.fixtureApprovals = [];
window.fixtureDenials = [];
const scene = new URLSearchParams(location.search).get("scene") || "review";
export { scene };
const id = "00000000-0000-4000-8000-000000000001";
const action = "github-account-check",
  revision = "0".repeat(64);
const expiresAt = Date.now() + 600000;
const entries = [
  {
    secretId: id,
    name: "GitHub read-only credential",
    action,
    revision,
    method: "GET",
    url: "https://api.github.com/user",
    origin: "https://api.github.com",
    auth: "bearer",
    credentialIds: [id],
  },
];
const secrets = [
  { secretId: id, name: entries[0].name, actions: [action] },
  { secretId: "00000000-0000-4000-8000-000000000002", name: "Docs search credential", actions: [] },
  {
    secretId: "00000000-0000-4000-8000-000000000003",
    name: "GitHub sandbox credential",
    actions: [],
  },
  {
    secretId: "00000000-0000-4000-8000-000000000004",
    name: "Analytics demo credential",
    actions: [],
  },
];
const firecrawl = {
  ...entries[0],
  name: "Firecrawl API key",
  action: "firecrawl-search",
  method: "POST",
  url: "https://api.firecrawl.dev/v2/search",
  origin: "https://api.firecrawl.dev",
  auth: "firecrawl-search",
  queryFromRequest: true,
};
const withFirecrawl = scene === "onboarding" || scene === "firecrawl-review";
function fixtureRequest() {
  if (window.fixtureDenials.length > 0) return null;
  const pending = { id: "00000000-0000-4000-8000-000000000005", action, revision, expiresAt };
  if (scene === "firecrawl-review" && window.fixtureApprovals.length === 0) {
    const query = new URLSearchParams(location.search).has("missing-query")
      ? {}
      : { inputs: { query: "Paseo plugin documentation" } };
    return { ...pending, action: firecrawl.action, ...query };
  }
  return scene === "review" ? pending : null;
}
const responses = {
  "bitwarden.requests.deny": (input) => {
    window.fixtureDenials.push(input);
    return { denied: true };
  },
  "bitwarden.approvals.add": (input) => {
    window.fixtureApprovals.push(input);
    return { expiresAt };
  },
  "bitwarden.catalog": () => ({
    connected: scene !== "connect",
    accessible: 4,
    configured: 1,
    secrets: withFirecrawl
      ? [{ secretId: id, name: firecrawl.name, actions: [firecrawl.action] }, ...secrets.slice(1)]
      : secrets,
    entries: withFirecrawl ? [firecrawl] : entries,
  }),
  "bitwarden.approvals.list": () => ({
    approvals:
      scene === "result"
        ? [{ action, secretId: id, expiresAt, used: true, outcome: 200 }]
        : scene === "firecrawl-review"
          ? window.fixtureApprovals.map(({ action, secretId }) => ({
              action,
              secretId,
              expiresAt,
              used: true,
              outcome: 200,
            }))
          : [],
    request: fixtureRequest(),
  }),
  "bitwarden.authentication.providers": () => ({
    providers: [
      "google-sheets",
      "gmail",
      "google-drive",
      "google-calendar",
      "google-docs",
      "google-forms",
      "outlook-mail",
      "outlook-calendar",
      "microsoft-onenote",
      "microsoft-word",
      "github",
      "slack",
      "notion",
      "hubspot",
      "linear",
    ],
    zapierConfigured: true,
  }),
  "bitwarden.authentication.zapier": ({ app }) => ({ status: "already_connected", service: app }),
};
const calls = Object.fromEntries(
  Object.entries(responses).map(([name, f]) => [name, async (input) => f(input)]),
);
const unavailable = async () => {
  throw new Error("Disabled in screenshot fixture");
};
export const useRpc = ({ name }) => calls[name] ?? unavailable;
