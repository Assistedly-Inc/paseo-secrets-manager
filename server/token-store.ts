import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { AsyncEntry } from "@napi-rs/keyring";
import { z } from "zod";

export interface TokenStore {
  read(signal: AbortSignal): Promise<string | null>;
  save(token: string): Promise<void>;
  delete(): Promise<void>;
}

const installation = z.object({
  plugins: z.object({ bitwarden: z.object({ path: z.string().refine(path.isAbsolute) }) }),
});
type Operation = "read" | "save" | "delete";
const macNodePaths = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"];

async function macNode() {
  for (const file of macNodePaths) {
    if (
      await access(file, constants.X_OK).then(
        () => true,
        () => false,
      )
    )
      return file;
  }
  throw new Error("Standalone Node.js is not installed in a supported location.");
}

function keychainCall(
  node: string,
  helper: string,
  account: string,
  operation: Operation,
  signal?: AbortSignal,
  token?: string,
) {
  return new Promise<string>((resolve, reject) => {
    let pipeFailed = false;
    const child = execFile(
      node,
      [helper, operation, account],
      { env: { PATH: "/usr/bin:/bin" }, signal, maxBuffer: 8192, killSignal: "SIGKILL" },
      (error, stdout) => {
        if (error || pipeFailed) reject(new Error("The macOS Keychain helper failed."));
        else resolve(stdout);
      },
    );
    // Do not settle before the helper exits: disconnect must wait for a started save.
    child.stdin?.on("error", () => {
      pipeFailed = true;
    });
    child.stdin?.end(token);
  });
}

export function keyringStore(directory: string): TokenStore {
  const account = createHash("sha256").update(directory).digest("hex");
  const pluginPath = async (signal?: AbortSignal) => {
    const file = path.resolve(directory, "../..", "config.json");
    const config = installation.parse(
      JSON.parse(await readFile(file, { encoding: "utf8", signal })),
    );
    return config.plugins.bitwarden.path;
  };

  if (process.platform === "darwin") {
    const call = async (operation: Operation, signal?: AbortSignal, token?: string) => {
      const [node, root] = await Promise.all([macNode(), pluginPath(signal)]);
      return keychainCall(
        node,
        path.join(root, "server", "keychain-helper.cjs"),
        account,
        operation,
        signal,
        token,
      );
    };
    return {
      read: async (signal) => (await call("read", signal)) || null,
      save: async (token) => {
        await call("save", undefined, token);
      },
      delete: async () => {
        await call("delete");
      },
    };
  }

  let credential: AsyncEntry | undefined;
  const entry = async (signal?: AbortSignal) => {
    if (credential) return credential;
    const load = createRequire(path.join(await pluginPath(signal), "package.json"));
    const { AsyncEntry: KeyringEntry } = load("@napi-rs/keyring") as {
      AsyncEntry: typeof AsyncEntry;
    };
    credential ??= new KeyringEntry("sh.paseo.bitwarden", account, {
      linux: { store: "secret-service" },
    });
    return credential;
  };
  return {
    read: async (signal) => (await entry(signal)).getPassword(signal),
    save: async (token) => (await entry()).setPassword(token),
    delete: async () => {
      // A false result means the entry is already absent, not that deletion failed.
      await (await entry()).deletePassword();
    },
  };
}
