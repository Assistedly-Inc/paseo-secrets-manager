import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { debuglog, promisify } from "node:util";
import { Agent, request as httpRequest } from "undici";
import { z } from "zod";
import { onePasswordActionName, onePasswordMethod } from "../shared/onepassword.js";

const maxConfig = 65_536;
const maxSecret = 8192;
const textCredential = /^[\x21-\x7e]+$/;
const reference = /^op:\/\/[a-z0-9]{26}\/[a-z0-9]{26}(?:\/[a-z0-9_. -]+)?\/[a-z0-9_. -]+$/i;
const actionSchema = z
  .object({
    reference: z
      .string()
      .max(512)
      .regex(reference)
      .refine((value) =>
        value
          .slice(5)
          .split("/")
          .every((part) => part.trim() === part && !["", ".", ".."].includes(part)),
      ),
    url: z
      .url()
      .max(2048)
      .refine((value) => {
        const url = new URL(value);
        return (
          url.protocol === "https:" &&
          url.href.startsWith("https://") &&
          !url.username &&
          !url.password &&
          !/[?#\\]/.test(value) &&
          /^[\x21-\x7e]+$/.test(value)
        );
      })
      .transform((value) => new URL(value).href),
    method: onePasswordMethod.default("HEAD"),
  })
  .strict();
const configSchema = z
  .object({
    cli: z
      .string()
      .max(4096)
      .refine((value) => path.isAbsolute(value) && !/\p{Cc}/u.test(value)),
    actions: z.record(onePasswordActionName, actionSchema),
  })
  .strict();

export interface OnePasswordTarget extends z.output<typeof actionSchema> {
  cli: string;
}

export function onePasswordDirectory() {
  const home = process.env.PASEO_HOME ?? "~/.paseo";
  const expanded =
    home === "~" || home.startsWith("~/") ? path.join(homedir(), home.slice(1)) : home;
  return path.resolve(expanded, "plugin-state", "onepassword");
}

async function readPrivate(directory: string, name: string, max: number) {
  const uid = process.getuid?.();
  const parent = await lstat(directory);
  if (!parent.isDirectory() || parent.uid !== uid || parent.mode & 0o077)
    throw new Error("Unsafe 1Password state directory");
  const handle = await open(
    path.join(directory, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== uid || info.mode & 0o077 || info.size > max)
      throw new Error("Unsafe 1Password file");
    const bytes = Buffer.alloc(max + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) throw new Error("1Password file changed");
    return bytes.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function loadOnePasswordTarget(
  directory: string,
  action: string,
): Promise<OnePasswordTarget> {
  const raw = await readPrivate(directory, "actions.json", maxConfig);
  const { cli, actions } = configSchema.parse(JSON.parse(raw));
  if (!Object.hasOwn(actions, action)) throw new Error("Unknown 1Password action");
  return { cli, ...actions[action] };
}

const exec = promisify(execFile);
async function readField(directory: string, target: OnePasswordTarget, signal: AbortSignal) {
  const token = (await readPrivate(directory, "service-account-token", maxSecret)).replace(
    /\r?\n$/,
    "",
  );
  if (!textCredential.test(token) || debuglog("child_process").enabled)
    throw new Error("Unavailable 1Password CLI environment");
  if (signal.aborted) throw new Error("1Password action cancelled");
  const profile = await mkdtemp(path.join(tmpdir(), "paseo-op-"));
  try {
    if (signal.aborted) throw new Error("1Password action cancelled");
    const { stdout } = await exec(target.cli, ["read", "--no-newline", target.reference], {
      cwd: profile,
      env: {
        HOME: profile,
        PATH: "/usr/bin:/bin",
        OP_CONFIG_DIR: profile,
        OP_SERVICE_ACCOUNT_TOKEN: token,
        OP_BIOMETRIC_UNLOCK_ENABLED: "false",
        OP_CACHE: "false",
        OP_DEBUG: "false",
      },
      signal,
      maxBuffer: maxSecret,
      killSignal: "SIGKILL",
      encoding: "utf8",
    });
    if (!textCredential.test(stdout) || stdout.length > maxSecret)
      throw new Error("Invalid 1Password field for a bearer header");
    return stdout;
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

// Direct dispatcher: no environment-proxy fallback, redirect interceptor, or retry agent.
async function sendHttps(target: OnePasswordTarget, value: string, signal: AbortSignal) {
  const dispatcher = new Agent({ connect: { rejectUnauthorized: true } });
  try {
    const { statusCode, body } = await httpRequest(target.url, {
      method: target.method,
      headers: { authorization: `Bearer ${value}` },
      idempotent: false,
      dispatcher,
      signal,
    });
    body.destroy();
    if ((statusCode >= 300 && statusCode < 400) || signal.aborted)
      throw new Error("1Password request redirected or cancelled");
    return statusCode;
  } finally {
    await dispatcher.destroy();
  }
}

export async function sendOnePasswordAction(
  directory: string,
  target: OnePasswordTarget,
  signal: AbortSignal,
) {
  if (signal.aborted) throw new Error("1Password action cancelled");
  const value = await readField(directory, target, signal);
  if (signal.aborted) throw new Error("1Password action cancelled");
  return sendHttps(target, value, signal);
}
