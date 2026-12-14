import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { prepareAppAuthentication, signInWithZapier } from "../server/app-authentication.js";
import {
  readConnectionToken,
  validateConsentLink,
  withConnectionMcp,
} from "../server/app-connection-mcp.js";

const appId = "MicrosoftOutlookCLIAPI";
const service = "Microsoft Outlook";
const url = `https://mcp.zapier.com/api/v1/connect-auth/${appId}?accountId=123`;
const signal = () => new AbortController().signal;

function backend() {
  return {
    discover: vi.fn(async (_app: string) => ({ apps: [{ app: service, selected_api: appId }] })),
    list: vi.fn(async (_id: string) => ({ connections: [] as unknown[] })),
    prepare: vi.fn(async (_id: string) => ({ auth_url: url })),
  };
}

describe("app authentication", () => {
  it("resolves Outlook and returns consent without claiming sign-in succeeded", async () => {
    const mcp = backend();
    expect(await prepareAppAuthentication("Outlook", mcp, signal())).toEqual({
      status: "consent_required",
      service,
      url,
    });
    expect(mcp.discover).toHaveBeenCalledWith("microsoft outlook");
    expect(mcp.prepare).toHaveBeenCalledExactlyOnceWith(appId, service);
  });

  it("asks for an exact app without listing or changing connections", async () => {
    const mcp = backend();
    mcp.discover.mockResolvedValue({
      apps: [
        { app: service, selected_api: appId },
        { app: "Microsoft Teams", selected_api: "MSTeamsCLIAPI" },
      ],
    });
    expect(await prepareAppAuthentication("Microsoft", mcp, signal())).toEqual({
      status: "choose_app",
      options: [service, "Microsoft Teams"],
    });
    expect(mcp.list).not.toHaveBeenCalled();
    expect(mcp.prepare).not.toHaveBeenCalled();
  });

  it("reuses an available connection but does not report an expired one as connected", async () => {
    const mcp = backend();
    mcp.list.mockResolvedValueOnce({ connections: [{ connection_id: 1, status: "connected" }] });
    expect(await prepareAppAuthentication(service, mcp, signal())).toEqual({
      status: "already_connected",
      service,
    });
    expect(mcp.prepare).not.toHaveBeenCalled();
    mcp.list.mockResolvedValueOnce({ connections: [{ connection_id: 1, expired: true }] });
    expect(await prepareAppAuthentication(service, mcp, signal())).toMatchObject({
      status: "consent_required",
    });
  });

  it("checks status without preparing a new consent link", async () => {
    const mcp = backend();
    expect(await prepareAppAuthentication(service, mcp, signal(), true)).toEqual({
      status: "not_connected",
      service,
    });
    expect(mcp.prepare).not.toHaveBeenCalled();
  });

  it("does not proceed after an aborted request", async () => {
    const mcp = backend();
    const cancel = new AbortController();
    mcp.list.mockImplementationOnce(async () => {
      cancel.abort();
      return { connections: [] };
    });
    await expect(prepareAppAuthentication(service, mcp, cancel.signal)).rejects.toThrow();
    expect(mcp.prepare).not.toHaveBeenCalled();
  });

  it.each([
    url.replace("https:", "http:"),
    `blob:${url}`,
    url.replace("mcp.zapier.com", "mcp.zapier.com.example.org"),
    url.replace("mcp.zapier.com", "user@mcp.zapier.com"),
    url.replace(appId, "MSTeamsCLIAPI"),
    `${url}#anything`,
    `${url}&accountId=456`,
    `${url}&redirect=https://example.org`,
    url.replace("123", "not-a-number"),
  ])("rejects unexpected consent URL %s", (value) => {
    expect(() => validateConsentLink(value, appId)).toThrow();
  });

  it("reports absent host setup without contacting Zapier", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "paseo-no-connection-"));
    try {
      await expect(signInWithZapier(directory, { app: "Slack" }, signal())).resolves.toEqual({
        status: "not_configured",
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ["Slack", "SlackCLIAPI"],
    ["Notion", "NotionCLIAPI"],
    ["Linear", "LinearCLIAPI"],
  ])("discovers %s by display name and uses only the returned API ID", async (app, id) => {
    const mcp = backend();
    mcp.discover.mockResolvedValue({ apps: [{ app, selected_api: id }] });
    const consent = `https://mcp.zapier.com/api/v1/connect-auth/${id}?accountId=123`;
    mcp.prepare.mockResolvedValue({ auth_url: consent });
    await expect(prepareAppAuthentication(app, mcp, signal())).resolves.toEqual({
      status: "consent_required",
      service: app,
      url: consent,
    });
    expect(mcp.list).toHaveBeenCalledExactlyOnceWith(id);
    expect(mcp.prepare).toHaveBeenCalledExactlyOnceWith(id, app);
  });

  it("only reads credentials from a private non-symlink file", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "paseo-connection-"));
    const filename = path.join(directory, "app-connection.json");
    try {
      await writeFile(filename, JSON.stringify({ token: "fixture" }), { mode: 0o600 });
      await expect(readConnectionToken(directory)).resolves.toBe("fixture");
      await chmod(filename, 0o644);
      await expect(readConnectionToken(directory)).rejects.toThrow();
      await rm(filename);
      await writeFile(path.join(directory, "target.json"), '{"token":"fixture"}', { mode: 0o600 });
      await symlink("target.json", filename);
      await expect(readConnectionToken(directory)).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it("uses only the three connection tools over authenticated Streamable HTTP", async () => {
  const calls: unknown[] = [];
  const fixtures = {
    discover_zapier_actions: { apps: [{ app: service, selected_api: appId }] },
    list_zapier_connections: { connections: [] },
    manage_zapier_connections: { auth_url: url },
  };
  const request: typeof fetch = async (input, init) => {
    expect(String(input)).toBe("https://mcp.zapier.com/api/v1/connect");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture");
    expect(init?.redirect).toBe("error");
    const message = JSON.parse(String(init?.body)) as {
      id?: number;
      method: string;
      params?: { name: keyof typeof fixtures };
    };
    if (message.id === undefined) return new Response(null, { status: 202 });
    let result: unknown;
    if (message.method === "initialize") {
      result = {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "fixture", version: "1" },
      };
    } else if (message.method === "tools/list") {
      result = {
        tools: Object.keys(fixtures).map((tool) => ({
          name: tool,
          inputSchema: {
            type: "object",
            properties: { action: { type: "string", enum: ["set_default", "connect"] } },
          },
        })),
      };
    } else {
      if (!message.params) throw new Error("Unexpected MCP request");
      calls.push(message.params);
      result = { content: [{ type: "text", text: JSON.stringify(fixtures[message.params.name]) }] };
    }
    return Response.json({ jsonrpc: "2.0", id: message.id, result });
  };
  const abort = signal();
  await expect(
    withConnectionMcp(
      "fixture",
      abort,
      (mcp) => prepareAppAuthentication(service, mcp, abort),
      request,
    ),
  ).resolves.toEqual({ status: "consent_required", service, url });
  expect(calls).toEqual([
    { name: "discover_zapier_actions", arguments: { app: service } },
    { name: "list_zapier_connections", arguments: { selected_api: appId } },
    { name: "manage_zapier_connections", arguments: { selected_api: appId, action: "connect" } },
  ]);
});
