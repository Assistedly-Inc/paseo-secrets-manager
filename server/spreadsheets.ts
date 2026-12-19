import { X509Certificate } from "node:crypto";
import { URL } from "node:url";
import { ProxyAgent, request as httpRequest } from "undici";
import { z } from "zod";
import { withOneCli } from "./onecli.js";
import { nodeAbortSignal } from "./app-connection-mcp.js";
import { spreadsheetPage, type SpreadsheetPage } from "../shared/spreadsheets.js";

const config = z.object({
  env: z.object({
    HTTPS_PROXY: z.string().max(4096).optional(),
    https_proxy: z.string().max(4096).optional(),
  }),
  caCertificate: z.string().max(16_384),
});
class SpreadsheetError extends Error {}

export function spreadsheetErrorMessage(error: unknown) {
  return error instanceof SpreadsheetError
    ? error.message
    : "Spreadsheet lookup failed. Check the host’s OneCLI gateway configuration and network. No spreadsheet list was returned.";
}

export function driveListUrl(token?: string) {
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.search = new URLSearchParams({
    q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
    fields: "nextPageToken,incompleteSearch,files(id,name)",
    pageSize: "50",
    orderBy: "name_natural",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
    ...(token ? { pageToken: token } : {}),
  }).toString();
  return url;
}

export async function loadSpreadsheetGateway(
  directory: string,
  signal: AbortSignal,
  request = fetch,
) {
  return withOneCli(directory, signal, async (base, init, agent) => {
    if (!agent)
      throw new SpreadsheetError(
        "Set a named agent in the host’s OneCLI configuration. No Drive request was sent.",
      );
    const url = new URL("/v1/container-config", base);
    url.searchParams.set("agent", agent);
    const response = await request(url, init);
    if (!response.ok) {
      await response.body?.cancel();
      throw new SpreadsheetError(
        "OneCLI could not load the configured agent’s gateway. Check the OneCLI host and agent settings.",
      );
    }
    const parsed = config.parse(await response.json());
    // Require TLS for remote proxies: CONNECT credentials must not travel in plaintext.
    const proxy = URL.parse(parsed.env.HTTPS_PROXY ?? parsed.env.https_proxy ?? "");
    const plaintextRemote =
      proxy?.protocol === "http:" && !["127.0.0.1", "[::1]", "localhost"].includes(proxy.hostname);
    if (plaintextRemote) {
      throw new SpreadsheetError(
        "OneCLI advertises an insecure or invalid proxy: the remote agent gateway uses plain HTTP. Enable TLS on the OneCLI agent gateway and configure it to advertise an HTTPS proxy. No Drive request was sent.",
      );
    }
    if (
      !proxy ||
      !proxy.hostname ||
      proxy.pathname !== "/" ||
      proxy.search ||
      proxy.hash ||
      !proxy.username ||
      !proxy.password ||
      (proxy.protocol !== "https:" && proxy.protocol !== "http:")
    ) {
      throw new SpreadsheetError(
        "OneCLI advertises an insecure or invalid proxy. Ask the host administrator to configure an HTTPS gateway (or a trusted local proxy). No Drive request was sent.",
      );
    }
    const ca = new X509Certificate(parsed.caCertificate);
    if (!ca.ca) throw new Error("Invalid gateway CA");
    return { proxy: proxy.href, ca: ca.toString() };
  });
}

// Private dispatcher for this request only: no environment proxy, global CA changes,
// redirects, subprocess, or direct-to-Drive fallback. Proxy credentials stay on CONNECT.
async function fetchDrive(url: URL, gateway: { proxy: string; ca: string }, signal: AbortSignal) {
  const dispatcher = new ProxyAgent({
    uri: gateway.proxy,
    requestTls: { ca: gateway.ca },
    maxResponseSize: 270_000,
  });
  try {
    const { body, statusCode } = await httpRequest(url, {
      dispatcher,
      signal: nodeAbortSignal.any([signal, nodeAbortSignal.timeout(190_000)]),
      method: "GET",
      idempotent: false,
    });
    return { status: statusCode, body: statusCode === 200 ? await body.text() : "" };
  } finally {
    await dispatcher.destroy();
  }
}

export async function listSpreadsheets(
  directory: string,
  signal: AbortSignal,
  token?: string,
  load = loadSpreadsheetGateway,
  get = fetchDrive,
): Promise<SpreadsheetPage> {
  if (signal.aborted)
    throw new SpreadsheetError("Spreadsheet lookup cancelled before querying Drive.");
  const gateway = await load(directory, signal);
  if (signal.aborted)
    throw new SpreadsheetError("Spreadsheet lookup cancelled before querying Drive.");
  const response = await get(driveListUrl(token), gateway, signal);
  if ([401, 403, 407].includes(response.status)) {
    throw new SpreadsheetError(
      "The request was not authorized. Check the configured OneCLI agent’s Google Drive grant and the account’s Drive read scope. Google Sheets sign-in alone is not enough.",
    );
  }
  if (response.status === 409)
    throw new SpreadsheetError(
      "OneCLI could not select a Drive account. Ask the administrator to scope the configured agent to the intended Google Drive connection.",
    );
  if (response.status !== 200)
    throw new SpreadsheetError(
      "The Google Drive listing did not complete. No spreadsheet list was returned.",
    );
  return spreadsheetPage.parse(JSON.parse(response.body));
}

export function spreadsheetSignal(tool: AbortSignal, lifetime: AbortSignal) {
  return nodeAbortSignal.any([tool, lifetime]);
}
