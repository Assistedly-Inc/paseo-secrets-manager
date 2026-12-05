import { z } from "zod";
import { secretId } from "../shared/contracts.js";

import {
  firecrawlQuery,
  firecrawlResultLimit,
  firecrawlSearchUrl,
  summarizeSearch,
} from "./firecrawl-search.js";

const authSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bearer") }).strict(),
  z.object({ type: z.literal("firecrawl-search"), query: firecrawlQuery }).strict(),
  z
    .object({
      type: z.literal("cloudflare-worker-secret"),
      tokenSecretId: secretId,
      binding: z.string().regex(/^[A-Z_][A-Z0-9_]{0,127}$/),
    })
    .strict(),
  z.object({ type: z.literal("basic"), usernameSecretId: secretId }).strict(),
  z
    .object({
      type: z.literal("api-key"),
      header: z
        .string()
        .regex(/^(?:x-[a-z0-9-]+|api-key)$/)
        .max(64),
    })
    .strict(),
]);
export const actionSchema = z
  .object({
    secretId,
    url: z.url().refine((value) => {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.hash;
    }),
    method: z.enum(["GET", "HEAD", "POST", "PUT"]).default("HEAD"),
    auth: authSchema.default({ type: "bearer" }),
    body: z.json().optional(),
  })
  .strict()
  .superRefine((action, ctx) => {
    if (action.auth.type === "firecrawl-search") {
      if (
        action.method !== "POST" ||
        action.url !== firecrawlSearchUrl ||
        action.body !== undefined
      )
        ctx.addIssue({ code: "custom", message: "Invalid Firecrawl search configuration" });
      return;
    }
    if (action.auth.type === "cloudflare-worker-secret") {
      if (
        action.method !== "PUT" ||
        action.body !== undefined ||
        action.auth.tokenSecretId === action.secretId ||
        !/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/workers\/scripts\/[a-z0-9-]+\/secrets$/.test(
          action.url,
        )
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid Worker secret destination" });
      }
      return;
    }
    if (
      action.method === "PUT" ||
      (action.body !== undefined && action.method !== "POST") ||
      (action.auth.type === "basic" && action.auth.usernameSecretId === action.secretId)
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid action configuration" });
    }
  });

export type Action = z.output<typeof actionSchema>;
export function credentialIds(action: Action) {
  if (action.auth.type === "cloudflare-worker-secret")
    return [action.secretId, action.auth.tokenSecretId];
  return action.auth.type === "basic"
    ? [action.secretId, action.auth.usernameSecretId]
    : [action.secretId];
}

export async function makeRequest(action: Action, read: (id: string) => Promise<string>) {
  const value = await read(action.secretId);
  const headers: Record<string, string> = {};
  switch (action.auth.type) {
    case "firecrawl-search":
      if (!/^[\x21-\x7e]+$/.test(value)) throw new Error("Invalid Firecrawl key");
      return {
        method: action.method,
        headers: { Authorization: `Bearer ${value}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          query: action.auth.query,
          limit: firecrawlResultLimit,
          sources: ["web"],
        }),
      };
    case "cloudflare-worker-secret": {
      const token = await read(action.auth.tokenSecretId);
      if (!/^[\x21-\x7e]+$/.test(token)) throw new Error("Invalid Cloudflare token");
      return {
        method: action.method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "secret_text", name: action.auth.binding, text: value }),
      };
    }
    case "bearer":
      if (!/^[\x21-\x7e]+$/.test(value)) throw new Error("Invalid bearer token");
      headers.Authorization = `Bearer ${value}`;
      break;
    case "basic": {
      const username = await read(action.auth.usernameSecretId);
      if (username.includes(":")) throw new Error("Invalid Basic username");
      headers.Authorization = `Basic ${Buffer.from(`${username}:${value}`, "utf8").toString("base64")}`;
      break;
    }
    case "api-key":
      if (!/^[\x21-\x7e]+$/.test(value)) throw new Error("Invalid API key");
      headers[action.auth.header] = value;
      break;
  }
  if (action.body === undefined) return { method: action.method, headers };
  headers["Content-Type"] = "application/json";
  return {
    method: action.method,
    headers,
    body: JSON.stringify(action.body),
  };
}

export async function summarizeResponse(response: Response, searchCredential?: string) {
  if (searchCredential !== undefined) return summarizeSearch(response, searchCredential);
  await response.body?.cancel();
  return { status: response.status };
}
