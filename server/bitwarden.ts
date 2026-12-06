import { createHash } from "node:crypto";
import { execCommand } from "@getpaseo/plugin/server";
import { constants } from "node:fs";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { actionName, secretId, type Selection } from "../shared/contracts.js";
import type { TokenStore } from "./token-store.js";

import {
  actionSchema,
  credentialIds,
  makeRequest,
  summarizeResponse,
  type Action,
} from "./http-action.js";

const defaultServerUrl = "https://vault.bitwarden.com";
const configSchema = z
  .object({
    cli: z.string().refine(path.isAbsolute).default("/usr/local/bin/bws"),
    serverUrl: z
      .url()
      .refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && url.href === `${url.origin}/`;
      })
      .default(defaultServerUrl),
    actions: z.record(z.string(), z.unknown()),
  })
  .strict();
function parseConfig(contents: string) {
  const { actions: rawActions, ...connection } = configSchema.parse(JSON.parse(contents));
  const actions: Record<string, Action> = Object.create(null);
  let invalidActions = 0;
  for (const [name, raw] of Object.entries(rawActions)) {
    const action = actionSchema.safeParse(raw);
    if (!actionName.safeParse(name).success || !action.success) {
      invalidActions++;
      continue;
    }
    actions[name] = action.data;
  }
  return { ...connection, actions, invalidActions };
}
type Config = ReturnType<typeof parseConfig>;
const metadataSchema = z.array(z.object({ id: secretId, key: z.string() }));
const secretSchema = z.object({
  id: secretId,
  value: z
    .string()
    .min(1)
    .max(16384)
    .refine((value) => !/\p{Cc}/u.test(value)),
});
export const unavailable =
  "Bitwarden operation unavailable. Check the approval, host configuration, and Bitwarden access.";

export const disconnectFailed =
  "Could not remove the saved Bitwarden token. Check the host credential store and try again.";

async function readPrivate(file: string, max: number) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.mode & 0o077 || info.uid !== process.getuid?.() || info.size > max)
      throw new Error("Invalid private file");
    const bytes = Buffer.alloc(max + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) throw new Error("Private file changed");
    return bytes.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}

function check(signal: AbortSignal) {
  if (signal.aborted) throw new Error(unavailable);
}

function fingerprint(config: Config, action: Action, revision: number) {
  return createHash("sha256")
    .update(JSON.stringify([config.cli, config.serverUrl, action, revision]))
    .digest("hex");
}

export class BitwardenActions {
  private active = 0;
  private saving = false;
  private tokenWrite?: Promise<void>;
  private deleting = false;
  private credentialOperations = new AbortController();
  private revision = 0;

  get credentialRevision() {
    return this.revision;
  }
  get disconnecting() {
    return this.deleting;
  }

  private readonly lifetime = new AbortController();

  constructor(
    private readonly directory: string,
    private readonly tokens: TokenStore,
    private readonly fetchUrl = fetch,
  ) {}

  close() {
    this.lifetime.abort();
  }

  private async withConfig<T>(
    operation: (config: Config, signal: AbortSignal) => Promise<T>,
    ...signals: AbortSignal[]
  ) {
    if (this.deleting || this.active >= 4) throw new Error(unavailable);
    this.active++;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 25_000);
    const sources = [
      ...new Set([...signals, this.lifetime.signal, this.credentialOperations.signal]),
    ];
    for (const source of sources) {
      source.addEventListener("abort", cancel, { once: true });
      if (source.aborted) cancel();
    }
    try {
      check(controller.signal);
      const contents = await readPrivate(path.join(this.directory, "actions.json"), 65_536).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return '{"actions":{}}';
          throw error;
        },
      );
      const config = parseConfig(contents);
      check(controller.signal);
      return await operation(config, controller.signal);
    } catch {
      // Never serialize CLI stderr, HTTP errors or validation issues involving credentials.
      throw new Error(unavailable);
    } finally {
      clearTimeout(timer);
      for (const source of sources) source.removeEventListener("abort", cancel);
      this.active--;
    }
  }

  private async cli(
    config: Config,
    args: string[],
    signal: AbortSignal,
    maxBuffer: number,
    candidate?: string,
  ): Promise<unknown> {
    check(signal);
    const token = candidate ?? (await this.tokens.read(signal));
    if (!token || !/^[\x21-\x7e]{1,4096}$/.test(token)) throw new Error(unavailable);
    const directory = await mkdtemp(path.join(tmpdir(), "paseo-bws-"));
    try {
      const file = path.join(directory, "config");
      // bws treats an explicit profile as authoritative: omitting server_base
      // here does not fall back to the built-in cloud endpoints.
      const origin = new URL(config.serverUrl).origin;
      await writeFile(
        file,
        `[profiles.default]\nserver_base = ${JSON.stringify(origin)}\nstate_opt_out = "true"\n`,
        { mode: 0o600, flag: "wx" },
      );
      args.push("--output", "json", "--color", "no", "--config-file", file);
      check(signal);
      const { stdout } = await execCommand(config.cli, args, {
        cwd: directory,
        env: { HOME: directory, PATH: "/usr/bin:/bin", BWS_ACCESS_TOKEN: token },
        shell: false,
        signal,
        killSignal: "SIGKILL",
        maxBuffer,
      });
      check(signal);
      return JSON.parse(stdout);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async metadata(config: Config, signal: AbortSignal, candidate?: string) {
    const rows = metadataSchema.parse(
      await this.cli(config, ["secret", "list"], signal, 1024 * 1024, candidate),
    );
    return new Map(rows.map(({ id, key }) => [id, key.slice(0, 256)]));
  }

  async saveToken(token: string, onSaved: () => void) {
    if (this.saving || this.deleting) throw new Error(unavailable);
    this.saving = true;
    const credentialSignal = this.credentialOperations.signal;
    try {
      return await this.withConfig(async (config, signal) => {
        const metadata = await this.metadata(config, signal, token);
        check(signal);
        // A started OS write must settle before disconnect can delete the entry.
        // Cancellation can't guarantee that an OS write did not take effect.
        const write = this.tokens.save(token);
        this.tokenWrite = write;
        try {
          await write;
        } finally {
          this.tokenWrite = undefined;
        }
        // Do not apply the validation deadline to an OS write already in progress.
        check(credentialSignal);
        check(this.lifetime.signal);
        this.revision++;
        onSaved();
        return { accessible: metadata.size, secrets: this.secretRows(config, metadata) };
      });
    } finally {
      this.saving = false;
    }
  }

  async disconnect(invalidate: () => void) {
    if (this.deleting || this.lifetime.signal.aborted) throw new Error(disconnectFailed);
    this.deleting = true;
    this.revision++;
    this.credentialOperations.abort();
    try {
      invalidate();
      // Verification is aborted above. Only a write that already began needs to drain.
      await this.tokenWrite?.catch(() => undefined);
      await this.tokens.delete();
      return { connected: false as const };
    } catch {
      // Native store errors must not be serialized, even if deletion failed.
      throw new Error(disconnectFailed);
    } finally {
      this.credentialOperations = new AbortController();
      this.deleting = false;
    }
  }

  private secretRows(config: Config, metadata: Map<string, string>) {
    const actionsById = new Map<string, string[]>();
    for (const [action, target] of Object.entries(config.actions)) {
      const ids = new Set(credentialIds(target));
      if (![...ids].every((id) => metadata.has(id))) continue;
      for (const id of ids) {
        const names = actionsById.get(id) ?? [];
        names.push(action);
        actionsById.set(id, names);
      }
    }
    return [...metadata]
      .map(([id, name]) => ({ secretId: id, name, actions: actionsById.get(id) ?? [] }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.secretId.localeCompare(b.secretId));
  }

  /** Verify the connection without listing secrets or returning Bitwarden metadata. */
  connectionStatus() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const token = await this.tokens.read(signal);
      if (token) {
        z.array(z.object({ id: z.uuid() })).parse(
          await this.cli(config, ["project", "list"], signal, 1024 * 1024, token),
        );
      }
      check(signal);
      if (this.saving || this.revision !== revision) throw new Error(unavailable);
      return { connected: Boolean(token) };
    });
  }

  /** Metadata for the settings screen, not an agent approval. */
  secrets() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const token = await this.tokens.read(signal);
      const metadata = token ? await this.metadata(config, signal, token) : null;
      check(signal);
      if (this.saving || this.revision !== revision) throw new Error(unavailable);
      return { secrets: metadata === null ? null : this.secretRows(config, metadata) };
    });
  }

  catalog() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const token = await this.tokens.read(signal);
      const metadata = token ? await this.metadata(config, signal, token) : null;
      check(signal);
      if (this.saving || this.revision !== revision) throw new Error(unavailable);
      const configured = Object.keys(config.actions).length;
      const summary = {
        configured,
        ...(config.invalidActions ? { invalidActions: config.invalidActions } : {}),
      };
      if (metadata === null)
        return { connected: false, accessible: 0, ...summary, secrets: [], entries: [] };
      const entries = Object.entries(config.actions).flatMap(([action, target]) => {
        const { secretId: id, url, method } = target;
        const name = metadata.get(id);
        const ids = credentialIds(target);
        return name === undefined || !ids.every((credentialId) => metadata.has(credentialId))
          ? []
          : [
              {
                action,
                secretId: id,
                name,
                origin: new URL(url).origin,
                url,
                auth: target.auth.type,
                ...(target.auth.type === "cloudflare-worker-secret"
                  ? { binding: target.auth.binding }
                  : {}),
                ...(target.auth.type === "firecrawl-search" ? { query: target.auth.query } : {}),
                credentialIds: ids,
                method,
                revision: fingerprint(config, target, revision),
              },
            ];
      });
      return {
        connected: true,
        accessible: metadata.size,
        ...summary,
        secrets: this.secretRows(config, metadata),
        entries,
      };
    });
  }

  requestTarget(name: string, ...signals: AbortSignal[]) {
    const revision = this.revision;
    return this.withConfig(
      async (config, signal) => {
        check(signal);
        const target = Object.hasOwn(config.actions, name) && config.actions[name];
        if (!target || this.saving || !(await this.tokens.read(signal)))
          throw new Error(unavailable);
        check(signal);
        if (this.saving || this.revision !== revision) throw new Error(unavailable);
        return fingerprint(config, target, revision);
      },
      ...signals,
    );
  }

  eligible(selection: Selection) {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const action = this.action(config, selection);
      const metadata = await this.metadata(config, signal);
      check(signal);
      if (!credentialIds(action).every((id) => metadata.has(id))) throw new Error(unavailable);
      if (this.saving || this.revision !== revision) throw new Error(unavailable);
      return fingerprint(config, action, revision);
    });
  }

  private action(config: Config, selection: Selection) {
    const action =
      Object.hasOwn(config.actions, selection.action) && config.actions[selection.action];
    if (!action || action.secretId !== selection.secretId) throw new Error(unavailable);
    return action;
  }

  run(
    selection: Selection,
    approvedTarget: string,
    claimAttempt: () => boolean,
    ...signals: AbortSignal[]
  ) {
    const revision = this.revision;
    return this.withConfig(
      async (config, signal) => {
        const action = this.action(config, selection);
        if (this.saving || fingerprint(config, action, revision) !== approvedTarget)
          throw new Error(unavailable);
        let searchCredential: string | undefined;
        const init = await makeRequest(action, async (id) => {
          const secret = secretSchema.parse(
            await this.cli(config, ["secret", "get", id], signal, 128 * 1024),
          );
          if (secret.id !== id) throw new Error(unavailable);
          if (action.auth.type === "firecrawl-search") searchCredential = secret.value;
          return secret.value;
        });
        if (this.saving || this.revision !== revision) throw new Error(unavailable);
        check(signal);
        if (!claimAttempt()) throw new Error(unavailable);
        const response = await this.fetchUrl(action.url, { ...init, redirect: "error", signal });
        const result = await summarizeResponse(response, searchCredential);
        check(signal);
        return result;
      },
      ...signals,
    );
  }
}
