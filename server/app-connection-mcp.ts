import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";

// These statics are available on Node >=22; React Native's ambient AbortSignal type omits them.
export const nodeAbortSignal = AbortSignal as typeof AbortSignal & {
  any(signals: AbortSignal[]): AbortSignal;
  timeout(milliseconds: number): AbortSignal;
};

const origin = "https://mcp.zapier.com";
const endpoint = `${origin}/api/v1/connect`;
const toolNames = {
  discover: "discover_zapier_actions",
  list: "list_zapier_connections",
  manage: "manage_zapier_connections",
} as const;

export function validateConsentLink(value: string, appId: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    !/^[A-Za-z0-9_]{1,100}$/.test(appId) ||
    url.pathname !== `/api/v1/connect-auth/${appId}` ||
    url.searchParams.size !== 1 ||
    !/^\d+$/.test(url.searchParams.get("accountId") ?? "")
  )
    throw new Error("Unexpected authentication link");
  return url.href;
}

export async function readConnectionToken(directory: string) {
  const handle = await open(
    path.join(directory, "app-connection.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== process.getuid?.() || info.mode & 0o077)
      throw new Error("App connection configuration must be private");
    const bytes = Buffer.alloc(8193);
    const { bytesRead } = await handle.read(bytes);
    if (bytesRead > 8192 || bytesRead !== info.size) throw new Error("Invalid configuration");
    return z
      .object({ token: z.string().regex(/^[!-~]{1,4096}$/) })
      .strict()
      .parse(JSON.parse(bytes.toString("utf8", 0, bytesRead))).token;
  } finally {
    await handle.close();
  }
}

export interface AppConnectionMcp {
  discover(app: string): Promise<unknown>;
  list(appId: string): Promise<unknown>;
  prepare(appId: string, appName: string): Promise<unknown>;
}

export async function withConnectionMcp<T>(
  token: string,
  signal: AbortSignal,
  run: (mcp: AppConnectionMcp) => Promise<T>,
  request = fetch,
): Promise<T> {
  const deadline = nodeAbortSignal.any([signal, nodeAbortSignal.timeout(15_000)]);
  if (deadline.aborted) throw new Error("Authentication canceled");
  const client = new Client({ name: "paseo-app-connection", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (input, init) => {
      const url = String(input);
      if (url !== endpoint) throw new Error("Unexpected Zapier MCP endpoint");
      return request(input, {
        ...init,
        redirect: "error",
        signal: init?.signal ? nodeAbortSignal.any([init.signal, deadline]) : deadline,
      });
    },
  });
  try {
    await client.connect(transport);
    const options = { signal: deadline };
    const catalog = await client.listTools({}, options);
    const tools = new Map(catalog.tools.map((tool) => [tool.name, tool.inputSchema]));
    async function call(name: string, args: Record<string, string>) {
      if (!tools.has(name)) throw new Error("Missing connection capability");
      const reply = await client.callTool({ name, arguments: args }, undefined, options);
      if (reply.isError) throw new Error("App connection request failed");
      if (reply.structuredContent) return reply.structuredContent;
      const content = z
        .array(z.object({ type: z.literal("text"), text: z.string() }))
        .length(1)
        .parse(reply.content);
      return JSON.parse(content[0].text) as unknown;
    }
    return await run({
      discover: (app) => call(toolNames.discover, { app }),
      list: (appId) => call(toolNames.list, { selected_api: appId }),
      prepare: (appId, appName) => {
        const properties = tools.get(toolNames.manage)?.properties;
        const action = z.object({ enum: z.array(z.string()) }).safeParse(properties?.action);
        const accepted = ["connect", "add", "add_connection", "connect_new", "create"];
        const operation = action.success
          ? accepted.find((value) => action.data.enum.includes(value))
          : "connect";
        if (!operation) throw new Error("Unsupported connection capability");
        return call(toolNames.manage, {
          selected_api: appId,
          action: operation,
          ...(properties?.app_display_name ? { app_display_name: appName } : {}),
        });
      },
    });
  } finally {
    await client.close();
  }
}
