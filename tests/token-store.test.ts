import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { keyringStore } from "../server/token-store.js";

const run = promisify(execFile);

async function fixture(linux: boolean, mode: "present" | "absent" | "locked") {
  const root = await mkdtemp(path.join(tmpdir(), "bitwarden-store-test-"));
  const directory = path.join(root, "plugin-state", "bitwarden");
  const account = createHash("sha256").update(directory).digest("hex");
  const recorded = path.join(root, "delete-log");
  const moduleDir = path.join(root, "node_modules", "@napi-rs", "keyring");
  try {
    // The helper and adapter resolve only this stub package, never a native keyring binding.
    await mkdir(moduleDir, { recursive: true });
    await writeFile(
      path.join(root, "config.json"),
      JSON.stringify({ plugins: { bitwarden: { path: root } } }),
    );
    await writeFile(
      path.join(moduleDir, "index.js"),
      `
const assert = require("node:assert/strict");
const fs = require("node:fs");
exports.AsyncEntry = class {
  constructor(service, account, options) {
    assert.equal(service, "sh.paseo.bitwarden");
    assert.equal(account, ${JSON.stringify(account)});
    assert.deepEqual(options, ${linux ? '{ linux: { store: "secret-service" } }' : "undefined"});
  }
  async getPassword() { throw new Error("delete must never read the token"); }
  async deletePassword() {
    fs.writeFileSync(${JSON.stringify(recorded)}, "delete");
    if (${JSON.stringify(mode)} === "locked") throw new Error("fixture locked");
    return ${mode === "present"};
  }
};`,
    );
    const helper = path.join(root, "keychain-helper.cjs");
    await copyFile(new URL("../server/keychain-helper.cjs", import.meta.url), helper);
    return { root, directory, account, recorded, helper };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

test.each(["present", "absent", "locked"] as const)("macOS helper delete: %s", async (mode) => {
  const { root, account, recorded, helper } = await fixture(false, mode);
  try {
    const result = run(process.execPath, [helper, "delete", account], { env: {} });
    if (mode === "locked") {
      await expect(result).rejects.toMatchObject({ code: 1, stdout: "", stderr: "" });
    } else {
      await expect(result).resolves.toEqual({ stdout: "", stderr: "" });
    }
    await expect(readFile(recorded, "utf8")).resolves.toBe("delete");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test.each(["present", "absent", "locked"] as const)(
  "Secret Service adapter delete: %s",
  async (mode) => {
    const { root, directory, recorded } = await fixture(true, mode);
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    try {
      Object.defineProperty(process, "platform", { ...platform, value: "linux" });
      const result = keyringStore(directory).delete();
      if (mode === "locked") await expect(result).rejects.toThrow("fixture locked");
      else await expect(result).resolves.toBeUndefined();
      await expect(readFile(recorded, "utf8")).resolves.toBe("delete");
    } finally {
      Object.defineProperty(process, "platform", platform);
      await rm(root, { recursive: true, force: true });
    }
  },
);
