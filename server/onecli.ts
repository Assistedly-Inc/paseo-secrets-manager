import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

import type { LoginProvider } from "../shared/services.js";
const googleConsent = {
  origin: "https://accounts.google.com",
  path: /^\/o\/oauth2\/(?:v2\/)?auth$/,
};
const githubConsent = { origin: "https://github.com", path: /^\/login\/oauth\/authorize$/ };
const configuration = z.object({
  url: z.url(),
  apiKey: z.string().min(1),
  workspaceId: z.string().min(1).nullish(),
});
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
  const expected = provider === "github" ? githubConsent : googleConsent;
  if (
    url.origin !== expected.origin ||
    !expected.path.test(url.pathname) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error("Unexpected consent destination");
  return url;
}

export async function loginWithOneCli(
  directory: string,
  provider: LoginProvider,
  signal: AbortSignal,
  request = fetch,
  launch = openBrowser,
): Promise<"already_connected" | "consent_opened"> {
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
    const options: RequestInit = {
      signal: controller.signal,
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        ...(settings.workspaceId ? { "X-Workspace-Id": settings.workspaceId } : {}),
      },
    };
    const response = await request(new URL(`/v1/connections?provider=${provider}`, base), options);
    if (!response.ok) throw new Error("OneCLI could not list connections");
    const existing = connections.parse(await response.json());
    if (existing.some(({ status }) => status === "connected")) return "already_connected";

    const flow = await request(new URL(`/v1/apps/${provider}/authorize`, base), options);
    if (flow.status < 300 || flow.status >= 400) throw new Error("OneCLI could not start consent");
    const url = consentUrl(provider, flow.headers.get("location"));
    if (controller.signal.aborted) throw new Error("Login canceled");
    await launch(url.href, controller.signal);
    return "consent_opened";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
