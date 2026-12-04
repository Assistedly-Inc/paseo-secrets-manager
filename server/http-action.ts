import { z } from "zod";
import { secretId } from "../shared/contracts.js";

const authSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bearer") }).strict(),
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
    method: z.enum(["GET", "HEAD", "POST"]).default("HEAD"),
    auth: authSchema.default({ type: "bearer" }),
    body: z.json().optional(),
  })
  .strict()
  .superRefine((action, ctx) => {
    if (
      (action.body !== undefined && action.method !== "POST") ||
      (action.auth.type === "basic" && action.auth.usernameSecretId === action.secretId)
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid action configuration" });
    }
  });

export type Action = z.output<typeof actionSchema>;
export function credentialIds(action: Action) {
  return action.auth.type === "basic"
    ? [action.secretId, action.auth.usernameSecretId]
    : [action.secretId];
}

export async function makeRequest(action: Action, read: (id: string) => Promise<string>) {
  const value = await read(action.secretId);
  const headers: Record<string, string> = {};
  switch (action.auth.type) {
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

export async function summarizeResponse(response: Response) {
  await response.body?.cancel();
  return { status: response.status };
}
