import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  type AppConnectionMcp,
  nodeAbortSignal,
  readConnectionToken,
  validateConsentLink,
  withConnectionMcp,
} from "./app-connection-mcp.js";

const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{N} .+&()-]+$/u);
const app = z.object({ app: name, selected_api: z.string().regex(/^[A-Za-z0-9_]{1,100}$/) });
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
  const query = name.parse(service);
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

export function appAuthenticationTool(directory: string, lifetime: AbortSignal) {
  return defineAgentTool({
    name: "authenticate_app",
    title: "Authenticate app",
    description:
      "Use only when the user explicitly asks to sign in, authenticate, connect a named app with OAuth, or verify that sign-in. Pass only the app name, not the whole request, a URL, or credentials. For example, use Microsoft Outlook for 'sign in to Microsoft Outlook'. If multiple apps are possible, ask the user to choose. For consent_required, reproduce the returned Click to authenticate Markdown link verbatim and ask the user to review the app's browser consent. Never request passwords, tokens or codes in chat. Do not claim success until the connection is confirmed. Authentication does not grant access in this chat. Prefer the dedicated sign-in tool for Google apps and GitHub.",
    input: z
      .object({
        app: name,
        checkOnly: z
          .boolean()
          .optional()
          .describe(
            "Set true when the user only wants to verify the current connection, without starting sign-in.",
          ),
      })
      .strict(),
    execute: async ({ app: appName, checkOnly }, { signal }) => {
      try {
        const token = await readConnectionToken(directory);
        const combined = nodeAbortSignal.any([signal, lifetime]);
        const result = await withConnectionMcp(token, combined, (mcp) =>
          prepareAppAuthentication(appName, mcp, combined, checkOnly),
        );
        if (result.status === "consent_required")
          return {
            text: `To sign in to ${result.service}, [Click to authenticate](<${result.url}>) and review the permissions in your browser. Sign-in is not complete yet.`,
            structuredContent: result,
          };
        if (result.status === "already_connected")
          return {
            text: `${result.service} is already connected. This does not grant this chat access.`,
            structuredContent: result,
          };
        if (result.status === "not_connected")
          return { text: `${result.service} is not connected.`, structuredContent: result };
        return {
          text:
            result.status === "choose_app"
              ? `Which app do you want to authenticate? ${result.options.join(", ")}.`
              : "No matching app was found. Ask for the app's full name.",
          structuredContent: result,
        };
      } catch {
        return {
          isError: true,
          text: "Could not prepare app authentication. Check the host's app connection configuration and try again. Never paste a token into chat.",
        };
      }
    },
  });
}
