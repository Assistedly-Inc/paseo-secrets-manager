import { createHash } from "node:crypto";
import { execCommand } from "@getpaseo/plugin/server";
import { constants } from "node:fs";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import type { ActionInputs } from "../shared/action-inputs.js";
import { discoverActions, type DiscoveryInput } from "./action-discovery.js";
import { actionName, secretId, type Selection } from "../shared/contracts.js";
import { openMacSetup } from "./mac-setup.js";
import { macKeychainCommand } from "./mac-keychain.js";
import { serviceNameForUrl } from "../shared/service-name.js";
import { keywordOverviewKeywords, keywordOverviewRequest } from "./keyword-research.js";

import {
  actionSchema,
  credentialIds,
  requiresQuery,
  validateInputs,
  makeRequest,
  summarizeResponse,
  type Action,
} from "./http-action.js";

const defaultServerUrl = "https://vault.bitwarden.com";
const configSchema = z
  .object({
    credentialRunner: z.string().refine(path.isAbsolute).optional(),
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
type Config = ReturnType<typeof parseConfig> & { useMacKeychain?: boolean };

function hasCredentialSource(config: Config) {
  return Boolean(config.credentialRunner || config.useMacKeychain);
}
const metadataSchema = z.array(z.object({ id: secretId, key: z.string() }));
const secretSchema = z.object({
  id: secretId,
  value: z
    .string()
    .min(1)
    .max(16384)
    .refine((value) => !/\p{Cc}/u.test(value)),
});
export class UnknownAction extends Error {}

export const unavailable =
  "Bitwarden operation unavailable. Check the approval, host configuration, and Bitwarden access.";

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

function fingerprint(config: Config, action: Action, revision: number, inputs?: ActionInputs) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        config.credentialRunner,
        config.useMacKeychain ?? false,
        config.cli,
        config.serverUrl,
        action,
        revision,
        inputs ?? null,
        ...(action.auth.type === "dataforseo-keyword-overview" ? [keywordOverviewRequest()] : []),
      ]),
    )
    .digest("hex");
}

type ConnectStatus = "connected" | "setup_required" | "setup_open" | "cancelled" | "unavailable";

export class BitwardenActions {
  private setup: { status: ConnectStatus } | undefined;
  private active = 0;
  private revision = 0;
  private macConnected = false;

  get credentialRevision() {
    return this.revision;
  }
  private readonly lifetime = new AbortController();

  constructor(
    private readonly directory: string,
    private readonly fetchUrl = fetch,
    private readonly keychainCommand = process.platform === "darwin"
      ? macKeychainCommand
      : undefined,
    private readonly setupMac = process.platform === "darwin" &&
    keychainCommand === macKeychainCommand
      ? openMacSetup
      : undefined,
  ) {}

  close() {
    this.lifetime.abort();
  }

  invalidateCredentials() {
    this.setup = undefined;
    this.macConnected = false;
    this.revision++;
  }

  private async withConfig<T>(
    operation: (config: Config, signal: AbortSignal) => Promise<T>,
    ...signals: AbortSignal[]
  ) {
    if (this.active >= 4) throw new Error(unavailable);
    this.active++;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 25_000);
    const sources = [...new Set([...signals, this.lifetime.signal])];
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
      const config: Config = parseConfig(contents);
      config.useMacKeychain = !config.credentialRunner && this.macConnected;
      return await operation(config, controller.signal);
    } catch (error) {
      if (error instanceof UnknownAction) throw error;
      // Never serialize CLI stderr, HTTP errors or validation issues involving credentials.
      // oxlint-disable-next-line eslint/preserve-caught-error -- The cause can contain credentials.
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
  ): Promise<unknown> {
    check(signal);
    if (!hasCredentialSource(config)) throw new Error(unavailable);
    return this.withCliProfile(config, async (file, directory) => {
      args.push("--output", "json", "--color", "no", "--config-file", file);
      check(signal);
      const command = config.credentialRunner
        ? { file: config.credentialRunner, args: [config.cli, ...args] }
        : this.keychainCommand?.(config.cli, args);
      if (!command) throw new Error(unavailable);
      const { stdout } = await execCommand(command.file, command.args, {
        cwd: directory,
        env: { HOME: directory, PATH: "/usr/bin:/bin" },
        shell: false,
        signal,
        killSignal: "SIGKILL",
        maxBuffer,
      });
      check(signal);
      return JSON.parse(stdout);
    });
  }

  private async withCliProfile<T>(
    config: Config,
    operation: (file: string, directory: string) => Promise<T>,
  ) {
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
      return await operation(file, directory);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async metadata(config: Config, signal: AbortSignal) {
    const rows = metadataSchema.parse(
      await this.cli(config, ["secret", "list"], signal, 1024 * 1024),
    );
    return new Map(rows.map(({ id, key }) => [id, key.slice(0, 256)]));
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

  /** Explicit UI action: only attempt the built-in Keychain fallback on Connect. */
  async connect(signal: AbortSignal, poll = false): Promise<{ status: ConnectStatus }> {
    check(signal);
    if (poll) return { status: this.setup?.status ?? "unavailable" };
    if (this.setup?.status === "setup_open") return { status: "setup_open" };
    const revision = this.revision;
    return this.withConfig(async (config, active) => {
      if (!config.credentialRunner) {
        if (!this.keychainCommand) return { status: "setup_required" as const };
        config.useMacKeychain = true;
      }
      try {
        await this.verifyConnection(config, active);
      } catch (error) {
        if (!config.useMacKeychain || !this.setupMac || this.macConnected) throw error;
        check(active);
        if (this.revision !== revision) throw error;
        if (this.setup?.status !== "setup_open") this.startMacSetup(config, signal, this.setupMac);
        return { status: "setup_open" as const };
      }
      check(active);
      if (this.revision !== revision) throw new Error(unavailable);
      if (config.useMacKeychain && !this.macConnected) {
        this.macConnected = true;
        this.revision++;
      }
      return { status: "connected" as const };
    }, signal);
  }

  private startMacSetup(config: Config, signal: AbortSignal, launch: typeof openMacSetup) {
    const setup: { status: ConnectStatus } = { status: "setup_open" };
    this.setup = setup;
    const revision = this.revision;
    const controller = new AbortController();
    const active = controller.signal;
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 180_000);
    const sources = new Set([signal, this.lifetime.signal]);
    for (const source of sources) {
      source.addEventListener("abort", cancel, { once: true });
      if (source.aborted) cancel();
    }
    void this.withCliProfile(config, (file, directory) =>
      launch(config.cli, file, directory, active),
    )
      .then((result) => {
        if (result !== "saved") {
          setup.status = result;
          return undefined;
        }
        check(active);
        // Read the current configuration and confirm that bws can use the saved item.
        return this.withConfig(async (current, verification) => {
          if (
            current.credentialRunner ||
            current.cli !== config.cli ||
            current.serverUrl !== config.serverUrl
          )
            throw new Error(unavailable);
          current.useMacKeychain = true;
          await this.verifyConnection(current, verification);
          check(verification);
          if (this.revision !== revision || this.setup !== setup) throw new Error(unavailable);
          this.macConnected = true;
          this.revision++;
          setup.status = "connected";
        }, active);
      })
      .catch(() => {
        setup.status = "unavailable";
      })
      .finally(() => {
        clearTimeout(timer);
        for (const source of sources) source.removeEventListener("abort", cancel);
      });
  }

  private async verifyConnection(config: Config, signal: AbortSignal) {
    z.array(z.object({ id: z.uuid() })).parse(
      await this.cli(config, ["project", "list"], signal, 1024 * 1024),
    );
  }

  /** Verify the connection without listing secrets or returning Bitwarden metadata. */
  connectionStatus() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      if (hasCredentialSource(config)) await this.verifyConnection(config, signal);
      check(signal);
      if (this.revision !== revision) throw new Error(unavailable);
      return { connected: hasCredentialSource(config) };
    });
  }

  /** Metadata for the settings screen, not an agent approval. */
  secrets() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const metadata = hasCredentialSource(config) ? await this.metadata(config, signal) : null;
      check(signal);
      if (this.revision !== revision) throw new Error(unavailable);
      return { secrets: metadata === null ? null : this.secretRows(config, metadata) };
    });
  }

  catalog() {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const metadata = hasCredentialSource(config) ? await this.metadata(config, signal) : null;
      check(signal);
      if (this.revision !== revision) throw new Error(unavailable);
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
                ...(target.auth.type === "firecrawl-search" && "query" in target.auth
                  ? { query: target.auth.query }
                  : {}),
                ...(requiresQuery(target) ? { queryFromRequest: true as const } : {}),
                ...(target.auth.type === "dataforseo-keyword-overview"
                  ? { keywords: [...keywordOverviewKeywords] }
                  : {}),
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

  findActions(input: DiscoveryInput, signal: AbortSignal) {
    const revision = this.revision;
    return this.withConfig(async (config, active) => {
      if (!hasCredentialSource(config))
        return { status: "not_connected", matches: [], truncated: false };
      const metadata = await this.metadata(config, active);
      check(active);
      if (this.revision !== revision) throw new Error(unavailable);
      const result = discoverActions(config.actions, metadata, input);
      return { status: result.matches.length ? "matched" : "no_match", ...result };
    }, signal);
  }

  requestTarget(name: string, ...signals: AbortSignal[]) {
    const revision = this.revision;
    return this.withConfig(
      async (config, signal) => {
        check(signal);
        const target = Object.hasOwn(config.actions, name) && config.actions[name];
        if (this.revision !== revision) throw new Error(unavailable);
        if (!target)
          throw new UnknownAction(
            "No configured action has that name. Use bitwarden_find_actions to find eligible actions by service or credential name.",
          );
        return {
          selection: { action: name, secretId: target.secretId },
          serviceName: serviceNameForUrl(target.url),
          credentialIds: credentialIds(target),
          revision: fingerprint(config, target, revision),
          prepare: (inputs?: ActionInputs) => {
            const validated = validateInputs(target, inputs);
            return { inputs: validated, target: fingerprint(config, target, revision, validated) };
          },
        };
      },
      ...signals,
    );
  }

  eligible(selection: Selection, inputs?: ActionInputs, expectedRevision?: string) {
    const revision = this.revision;
    return this.withConfig(async (config, signal) => {
      const action = this.action(config, selection);
      const metadata = await this.metadata(config, signal);
      if (!credentialIds(action).every((id) => metadata.has(id))) throw new Error(unavailable);
      if (this.revision !== revision) throw new Error(unavailable);
      if (expectedRevision && fingerprint(config, action, revision) !== expectedRevision)
        throw new Error(unavailable);
      return fingerprint(config, action, revision, validateInputs(action, inputs));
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
    inputs: ActionInputs | undefined,
    ...signals: AbortSignal[]
  ) {
    const revision = this.revision;
    return this.withConfig(
      async (config, signal) => {
        const action = this.action(config, selection);
        if (
          fingerprint(config, action, revision, validateInputs(action, inputs)) !== approvedTarget
        )
          throw new Error(unavailable);
        let searchCredential: string | undefined;
        const init = await makeRequest(
          action,
          async (id) => {
            const secret = secretSchema.parse(
              await this.cli(config, ["secret", "get", id], signal, 128 * 1024),
            );
            if (secret.id !== id) throw new Error(unavailable);
            if (action.auth.type === "firecrawl-search") searchCredential = secret.value;
            return secret.value;
          },
          inputs,
        );
        if (this.revision !== revision) throw new Error(unavailable);
        check(signal);
        if (!claimAttempt()) throw new Error(unavailable);
        const response = await this.fetchUrl(action.url, { ...init, redirect: "error", signal });
        const result = await summarizeResponse(response, action, searchCredential);
        check(signal);
        return result;
      },
      ...signals,
    );
  }
}
