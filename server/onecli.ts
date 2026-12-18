import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

import { providers, type LoginProvider } from "../shared/services.js";
// Provider-side authorize URLs from OneCLI's packages/api/src/apps (553f235).
// Do not accept destinations advertised by a vault label or a dynamically listed provider.
const google = [
  "https://accounts.google.com/o/oauth2/auth",
  "https://accounts.google.com/o/oauth2/v2/auth",
];
const microsoft = ["https://login.microsoftonline.com/common/oauth2/v2.0/authorize"];
const atlassian = ["https://auth.atlassian.com/authorize"];
const consentEndpoints: Record<LoginProvider, readonly string[]> = {
  gmail: google,
  github: ["https://github.com/login/oauth/authorize"],
  "google-drive": google,
  "google-calendar": google,
  "google-chat": google,
  "google-contacts": google,
  "google-admin": google,
  "google-analytics": google,
  "google-classroom": google,
  "google-docs": google,
  "google-forms": google,
  "google-meet": google,
  "google-photos": google,
  "google-search-console": google,
  "google-sheets": google,
  "google-slides": google,
  "google-tasks": google,
  "google-keep": google,
  youtube: google,
  attio: ["https://app.attio.com/authorize"],
  bitbucket: ["https://bitbucket.org/site/oauth2/authorize"],
  confluence: atlassian,
  dropbox: ["https://www.dropbox.com/oauth2/authorize"],
  fathom: ["https://fathom.video/external/v1/oauth2/authorize"],
  gitlab: ["https://gitlab.com/oauth/authorize"],
  hubspot: ["https://app.hubspot.com/oauth/authorize"],
  jira: atlassian,
  linear: ["https://linear.app/oauth/authorize"],
  linkedin: ["https://www.linkedin.com/oauth/v2/authorization"],
  "microsoft-onenote": microsoft,
  "microsoft-word": microsoft,
  monday: ["https://auth.monday.com/oauth2/authorize"],
  notion: ["https://api.notion.com/v1/oauth/authorize"],
  "outlook-calendar": microsoft,
  "outlook-mail": microsoft,
  salesforce: [
    "https://login.salesforce.com/services/oauth2/authorize",
    "https://test.salesforce.com/services/oauth2/authorize",
  ],
  sentry: ["https://sentry.io/oauth/authorize/"],
  supabase: ["https://api.supabase.com/v1/oauth/authorize"],
  todoist: ["https://app.todoist.com/oauth/authorize"],
  webflow: ["https://webflow.com/oauth/authorize"],
  x: ["https://x.com/i/oauth2/authorize"],
  "zoho-crm": ["https://accounts.zoho.com/oauth/v2/auth"],
  zoom: ["https://zoom.us/oauth/authorize"],
};
const configuration = z.object({
  url: z.url(),
  apiKey: z.string().min(1),
  workspaceId: z.string().min(1).nullish(),
  projectId: z.string().min(1).nullish(),
  agent: z.string().min(1).max(128).nullish(),
});
const appCatalog = z.array(z.object({ id: z.string(), connectionType: z.string() })).max(500);
const connections = z.array(z.object({ status: z.string() }));
const run = promisify(execFile);

async function readConfiguration(directory: string) {
  const handle = await open(
    path.join(directory, "..", "onecli", "configuration.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== process.getuid?.() || info.mode & 0o077)
      throw new Error("Not a private OneCLI configuration");
    const bytes = Buffer.alloc(16_385);
    const { bytesRead } = await handle.read(bytes);
    if (bytesRead > 16_384 || bytesRead !== info.size) throw new Error("Invalid configuration");
    return configuration.parse(JSON.parse(bytes.toString("utf8", 0, bytesRead)));
  } finally {
    await handle.close();
  }
}

async function openBrowser(url: string, signal: AbortSignal) {
  // This runs on the daemon host, not on the device displaying a remote chat.
  if (process.platform !== "darwin") throw new Error("No local browser integration");
  await run("/usr/bin/open", [url], { signal, timeout: 5000 });
}

function consentUrl(provider: LoginProvider, location: string | null) {
  const url = new URL(location ?? "");
  if (
    url.protocol !== "https:" ||
    !consentEndpoints[provider].includes(url.origin + url.pathname) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error("Unexpected consent destination");
  return url;
}

export async function withOneCli<T>(
  directory: string,
  signal: AbortSignal,
  operation: (
    base: URL,
    options: RequestInit & { signal: AbortSignal },
    agent: string | null,
  ) => Promise<T>,
): Promise<T> {
  const settings = await readConfiguration(directory);
  const base = new URL(settings.url);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw new Error("Invalid OneCLI origin");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) throw new Error("Login canceled");
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15_000);
  try {
    const options: RequestInit & { signal: AbortSignal } = {
      signal: controller.signal,
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        ...(settings.workspaceId ? { "X-Workspace-Id": settings.workspaceId } : {}),
        ...(settings.projectId ? { "X-Project-Id": settings.projectId } : {}),
      },
    };
    return await operation(base, options, settings.agent ?? null);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export function listOneCliProviders(directory: string, signal: AbortSignal, request = fetch) {
  return withOneCli(directory, signal, async (base, options) => {
    const response = await request(new URL("/v1/apps", base), options);
    if (!response.ok) throw new Error("OneCLI could not list apps");
    const apps = appCatalog.parse(await response.json());
    const eligible = new Set<LoginProvider>();
    for (const { id, connectionType } of apps) {
      const provider = providers.safeParse(id);
      if (provider.success && connectionType === "oauth") eligible.add(provider.data);
    }
    return [...eligible];
  });
}

export async function loginWithOneCli(
  directory: string,
  provider: LoginProvider,
  signal: AbortSignal,
  request = fetch,
  launch = openBrowser,
): Promise<"already_connected" | "consent_opened"> {
  return withOneCli(directory, signal, async (base, options) => {
    const response = await request(new URL(`/v1/connections?provider=${provider}`, base), options);
    if (!response.ok) throw new Error("OneCLI could not list connections");
    const existing = connections.parse(await response.json());
    if (existing.some(({ status }) => status === "connected")) return "already_connected";

    const flow = await request(new URL(`/v1/apps/${provider}/authorize`, base), options);
    if (flow.status < 300 || flow.status >= 400) throw new Error("OneCLI could not start consent");
    const url = consentUrl(provider, flow.headers.get("location"));
    if (options.signal.aborted) throw new Error("Login canceled");
    await launch(url.href, options.signal);
    return "consent_opened";
  });
}
