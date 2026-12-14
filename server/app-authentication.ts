import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { zapierAppName, zapierSignInInput, zapierSignInResult } from "../shared/zapier-sign-in.js";
import {
  type AppConnectionMcp,
  nodeAbortSignal,
  readConnectionToken,
  validateConsentLink,
  withConnectionMcp,
} from "./app-connection-mcp.js";

const app = z.object({
  app: zapierAppName,
  selected_api: z.string().regex(/^[A-Za-z0-9_]{1,100}$/),
});
const discovery = z.object({ apps: z.array(app).max(100) });
const connections = z.object({
  connections: z.array(
    z.object({
      id: z.union([z.string().min(1), z.number().int()]).optional(),
      connection_id: z.union([z.string().min(1), z.number().int()]).optional(),
      status: z.string().optional(),
      is_expired: z.boolean().optional(),
      expired: z.boolean().optional(),
      is_active: z.boolean().optional(),
      is_valid: z.boolean().optional(),
    }),
  ),
});
const consent = z.object({
  auth_url: z.string().max(2048).optional(),
  connectAuthUrl: z.string().max(2048).optional(),
  connection_url: z.string().max(2048).optional(),
  url: z.string().max(2048).optional(),
});

const aliases = new Map([
  ["outlook", "microsoft outlook"],
  ["teams", "microsoft teams"],
  ["excel", "microsoft excel"],
]);

export async function prepareAppAuthentication(
  service: string,
  mcp: AppConnectionMcp,
  signal: AbortSignal,
  checkOnly = false,
) {
  const query = zapierAppName.parse(service);
  const normalized = query.toLowerCase();
  const target = aliases.get(normalized) ?? normalized;
  if (signal.aborted) throw new Error("Authentication canceled");
  const { apps } = discovery.parse(await mcp.discover(aliases.has(normalized) ? target : query));
  const exact = apps.filter((item) => item.app.toLowerCase() === target);
  if (exact.length !== 1) {
    const options = [...new Set((exact.length ? exact : apps).map((item) => item.app))].slice(0, 8);
    return options.length
      ? { status: "choose_app" as const, options }
      : { status: "not_found" as const };
  }
  const { app: serviceName, selected_api: appId } = exact[0];
  if (signal.aborted) throw new Error("Authentication canceled");
  const existing = connections.parse(await mcp.list(appId));
  if (signal.aborted) throw new Error("Authentication canceled");
  if (
    existing.connections.some(
      (record) =>
        record.is_expired !== true &&
        record.expired !== true &&
        record.is_active !== false &&
        record.is_valid !== false &&
        (record.status
          ? /^(connected|active|valid)$/i.test(record.status)
          : record.id !== undefined || record.connection_id !== undefined),
    )
  )
    return { status: "already_connected" as const, service: serviceName };

  if (checkOnly) return { status: "not_connected" as const, service: serviceName };
  const response = consent.parse(await mcp.prepare(appId, serviceName));
  if (signal.aborted) throw new Error("Authentication canceled");
  const url = validateConsentLink(
    response.auth_url ?? response.connectAuthUrl ?? response.connection_url ?? response.url ?? "",
    appId,
  );
  return { status: "consent_required" as const, service: serviceName, url };
}

export async function signInWithZapier(
  directory: string,
  input: z.output<typeof zapierSignInInput>,
  signal: AbortSignal,
): Promise<z.output<typeof zapierSignInResult>> {
  try {
    if (signal.aborted) return { status: "unavailable" };
    const token = await readConnectionToken(directory);
    return await withConnectionMcp(token, signal, (mcp) =>
      prepareAppAuthentication(input.app, mcp, signal, input.checkOnly),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return { status: "not_configured" };
    }
    return { status: "unavailable" };
  }
}

export function appAuthenticationTool(directory: string, lifetime: AbortSignal) {
  return defineAgentTool({
    name: "authenticate_app",
    title: "Connect an app in Zapier",
    description:
      "Default for explicit requests to sign in, authenticate, connect a named app for Zapier use, or check that app connection. Use onecli_login instead when the user explicitly needs OneCLI, CLI, or direct API access. Pass only the app name and use checkOnly for a status check. For consent_required, share the returned Click to authenticate link so the user can review consent. Do not claim sign-in is complete until confirmed. Never request credentials in chat or imply that a Zapier connection enables actions or grants chat access.",
    input: zapierSignInInput,
    execute: async (input, { signal }) => {
      const result = await signInWithZapier(
        directory,
        input,
        nodeAbortSignal.any([signal, lifetime]),
      );
      let text: string;
      switch (result.status) {
        case "consent_required":
          text = `To connect ${result.service} in Zapier, [Click to authenticate](<${result.url}>) and review the permissions in your browser. Sign-in is not complete yet.`;
          break;
        case "already_connected":
          text = `${result.service} is already connected in Zapier. This does not grant this chat access.`;
          break;
        case "not_connected":
          text = `${result.service} is not connected in Zapier.`;
          break;
        case "choose_app":
          text = `Which app do you want to connect in Zapier? ${result.options.join(", ")}.`;
          break;
        case "not_found":
          text = "Zapier found no matching app. Ask for the app’s full name.";
          break;
        case "not_configured":
          text =
            "Zapier MCP sign-in is not configured on this host. Ask the host administrator to set it up. Never paste a token into chat.";
          break;
        case "unavailable":
          text =
            "Could not prepare app sign-in through Zapier MCP. Check the host’s agentic Zapier server configuration. Never paste a token into chat.";
          break;
      }
      return {
        text,
        structuredContent: result,
        ...(result.status === "not_configured" || result.status === "unavailable"
          ? { isError: true }
          : {}),
      };
    },
  });
}
