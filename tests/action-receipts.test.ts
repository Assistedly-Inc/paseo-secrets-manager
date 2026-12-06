import { chmod, lstat, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server.js";
import { ActionReceipts } from "../server/action-receipts.js";
import { listActionReceipts } from "../shared/contracts.js";

const chat = { agentId: "fixture-chat", workspaceId: "fixture-workspace" };
const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "bitwarden-receipts-test-"));
  directories.push(root);
  const directory = path.join(root, "private");
  return {
    directory,
    store: new ActionReceipts(directory),
    file: path.join(directory, "action-receipts-v1.json"),
  };
}

test("reads do not create files; receipt snapshots use private modes and survive a new store", async () => {
  const { directory, store, file } = await fixture();
  expect(await store.list(chat)).toEqual({ receipts: [], incomplete: false });
  await expect(lstat(directory)).rejects.toMatchObject({ code: "ENOENT" });
  const now = Date.now();
  store.record(chat, "health", "GitHub", 403);
  store.record({ ...chat, workspaceId: null }, "standalone", "Firecrawl", "denied");
  await store.flush();
  const restarted = new ActionReceipts(directory);
  const { receipts, incomplete } = await restarted.list(chat);
  expect(incomplete).toBe(false);
  expect(receipts).toEqual([
    {
      id: expect.any(String),
      action: "health",
      service: "GitHub",
      at: expect.any(Number),
      outcome: 403,
    },
  ]);
  expect(receipts[0]!.at).toBeGreaterThanOrEqual(now);
  expect((await restarted.list({ ...chat, workspaceId: null })).receipts[0]?.action).toBe(
    "standalone",
  );
  expect((await restarted.list({ ...chat, workspaceId: "another" })).receipts).toEqual([]);
  expect((await restarted.list({ ...chat, agentId: "another" })).receipts).toEqual([]);
  expect((await lstat(directory)).mode & 0o777).toBe(0o700);
  expect((await lstat(file)).mode & 0o777).toBe(0o600);
  expect(listActionReceipts.input.safeParse(chat).success).toBe(false);
  expect(listActionReceipts.output.safeParse({ receipts, incomplete }).success).toBe(true);
});

test("serialized concurrent submissions, queue bounds, and both retention limits", async () => {
  const { store, file } = await fixture();
  for (let i = 0; i < 25; i++) store.record(chat, `action-${i}`, "GitHub", 200);
  const result = await store.list(chat);
  expect(result.receipts.map(({ action }) => action)).toEqual(
    Array.from({ length: 20 }, (_, i) => `action-${24 - i}`),
  );
  expect(result.incomplete).toBe(false);
  for (let batch = 0; batch < 3; batch++) {
    for (let i = 0; i < 100; i++)
      store.record({ ...chat, agentId: `chat-${batch}-${i}` }, "action", "GitHub", "denied");
    await store.flush();
  }
  expect(JSON.parse(await readFile(file, "utf8"))).toHaveLength(256);
  expect((await store.list(chat)).receipts).toEqual([]);
  for (let i = 0; i < 129; i++) store.record(chat, `overflow-${i}`, "GitHub", 200);
  const overflow = await store.list(chat);
  expect(overflow.incomplete).toBe(true);
  expect(overflow.receipts[0]?.action).toBe("overflow-127");
});

test("invalid or linked snapshots fail closed and are not overwritten", async () => {
  const { store, file } = await fixture();
  store.record(chat, "seed", "GitHub", 200);
  await store.flush();
  const original = await readFile(file, "utf8");
  await chmod(file, 0o644);
  store.record(chat, "unsafe-mode", "GitHub", 200);
  expect(await store.list(chat)).toEqual({ receipts: [], incomplete: true });
  expect(await readFile(file, "utf8")).toBe(original);
  await chmod(file, 0o600);
  const invalid = JSON.stringify([{ ...JSON.parse(original)[0], requestBody: "private-fixture" }]);
  await writeFile(file, invalid);
  store.record(chat, "malformed", "GitHub", 200);
  expect(await store.list(chat)).toEqual({ receipts: [], incomplete: true });
  expect(await readFile(file, "utf8")).toBe(invalid);
  const target = `${file}.target`;
  await writeFile(target, original, { mode: 0o600 });
  await rm(file);
  await symlink(target, file);
  store.record(chat, "linked", "GitHub", 200);
  expect(await store.list(chat)).toEqual({ receipts: [], incomplete: true });
  expect(await readFile(target, "utf8")).toBe(original);
  expect((await lstat(file)).isSymbolicLink()).toBe(true);
});

test("the receipt RPC uses the daemon snapshot workspace, never a workspace supplied by a caller", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "receipt-rpc-test-"));
  directories.push(root);
  vi.stubEnv("PASEO_HOME", root);
  const store = new ActionReceipts(path.join(root, "plugin-state", "bitwarden"));
  store.record(chat, "in-selected-workspace", "GitHub", 204);
  store.record({ ...chat, workspaceId: "elsewhere" }, "in-other-workspace", "GitHub", "denied");
  await store.flush();

  const handle = vi.fn();
  const stop = contribute({ handle, addHook: vi.fn() } as unknown as PluginServerContext);
  try {
    const list = handle.mock.calls.find(([contract]) => contract === listActionReceipts)?.[1];
    const agent = { id: chat.agentId, workspaceId: chat.workspaceId };
    const refresh = vi.fn().mockResolvedValueOnce({ agent }).mockResolvedValueOnce(null);
    const ref = vi.fn(() => ({ refresh }));
    const context = { paseo: { agents: { ref } } };
    await expect(list({ agentId: chat.agentId }, context)).resolves.toEqual({
      receipts: [expect.objectContaining({ action: "in-selected-workspace" })],
      incomplete: false,
    });
    await expect(list({ agentId: "unknown" }, context)).resolves.toEqual({
      receipts: [],
      incomplete: true,
    });
    expect(ref.mock.calls).toEqual([[chat.agentId], ["unknown"]]);
  } finally {
    await stop();
  }
});
