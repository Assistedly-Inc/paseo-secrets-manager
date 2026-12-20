import type { defineAgentTool, PluginServerContext } from "@getpaseo/plugin/server";
import { randomUUID } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MockAgent, type Agent } from "undici";
import { afterEach, expect, test, vi } from "vitest";
import { OnePasswordApprovals } from "../server/onepassword-approvals.js";
import { sendOnePasswordAction, type OnePasswordTarget } from "../server/onepassword-host.js";

import { registerOnePassword } from "../server/onepassword-tools.js";
import {
  decideOnePasswordRequest,
  onePasswordPending,
  onePasswordRequest,
} from "../shared/onepassword.js";

const mocks = vi.hoisted(() => ({ dispatcher: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  Agent: function mockAgent(options: Agent.Options) {
    return mocks.dispatcher(options);
  },
}));

const fakeToken = "mock-service-account-token";
const fakeValue = "mock-bearer-field-value";
const reference = "op://abcdefghijklmnopqrstuvwxyz/0123456789abcdefghijklmnop/Api Key";
const endpoint = "https://approved.example";
const action = { reference, url: `${endpoint}/status`, method: "GET" } as const;
const actionName = "service-status";
const chat = "chat-a";
const signal = new AbortController().signal;
const roots = new Set<string>();

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  mocks.dispatcher.mockReset();
  await Promise.all([...roots].map((root) => rm(root, { recursive: true, force: true })));
  roots.clear();
});

async function fixture(mode: "ok" | "fail" | "invalid" = "ok") {
  const root = await mkdtemp(path.join(tmpdir(), "onepassword-tests-"));
  roots.add(root);
  const cli = path.join(root, "op fixture");
  const calls = path.join(root, "calls");
  const config = path.join(root, "actions.json");
  const token = path.join(root, "service-account-token");
  const outputs = {
    ok: `printf '%s' '${fakeValue}'`,
    fail: `printf '%s' '${fakeToken}' >&2; printf '%s' '${fakeValue}'; exit 15`,
    invalid: "printf 'not\\na-header'",
  };
  const script = `#!/bin/sh
set -eu
printf 'called\\n' >> '${calls}'
[ "$#" = 3 ] && [ "$1" = read ] && [ "$2" = --no-newline ] && [ "$3" = '${reference}' ] || exit 10
[ "$OP_SERVICE_ACCOUNT_TOKEN" = '${fakeToken}' ] || exit 11
[ "$OP_BIOMETRIC_UNLOCK_ENABLED" = false ] && [ "$OP_CACHE" = false ] && [ "$OP_DEBUG" = false ] || exit 12
[ "\${OP_CONNECT_TOKEN+x}\${OP_CONNECT_HOST+x}\${OP_SESSION+x}\${BWS_ACCESS_TOKEN+x}" = '' ] || exit 13
[ "$HOME" = "$OP_CONFIG_DIR" ] && [ "$HOME" -ef . ] || exit 14
${outputs[mode]}
`;
  await writeFile(cli, script, { mode: 0o700 });
  const writeConfig = (overrides: Record<string, unknown> = {}) =>
    writeFile(
      config,
      JSON.stringify({ cli, actions: { [actionName]: { ...action, ...overrides } } }),
      { mode: 0o600 },
    );
  await writeConfig();
  await writeFile(token, `${fakeToken}\n`, { mode: 0o600 });
  return { root, calls, config, token, writeConfig };
}

async function pending(approvals: OnePasswordApprovals) {
  await vi.waitFor(() => expect(approvals.get(chat)).not.toBeNull());
  return approvals.get(chat)!;
}

function mockHttp(statusCode: number) {
  const agent = new MockAgent();
  agent.disableNetConnect();
  // MockAgent has close(), but does not implement the real Agent's destroy().
  vi.spyOn(agent, "destroy").mockImplementation(async () => agent.close());
  mocks.dispatcher.mockReturnValue(agent);
  agent
    .get(endpoint)
    .intercept({
      path: "/status",
      method: "GET",
      headers: { authorization: `Bearer ${fakeValue}` },
    })
    .reply(statusCode, `echo ${fakeValue}`, {
      headers: { location: "https://elsewhere.example/redirect" },
    });
  return agent;
}

test("one exact chat request runs one fixed action with no Bitwarden or alternate OP environment", async () => {
  const { root, calls } = await fixture();
  vi.stubEnv("OP_CONNECT_HOST", "https://untrusted.example");
  vi.stubEnv("OP_CONNECT_TOKEN", "mock-other-token");
  vi.stubEnv("OP_SESSION", "mock-session");
  vi.stubEnv("OP_SERVICE_ACCOUNT_TOKEN", "mock-wrong-token");
  vi.stubEnv("BWS_ACCESS_TOKEN", undefined);
  const agent = mockHttp(200);
  const approvals = new OnePasswordApprovals(root);
  const run = approvals.request(chat, actionName, signal);
  const request = await pending(approvals);
  expect(request).toEqual({
    ...action,
    action: actionName,
    id: expect.any(String),
    expiresAt: expect.any(Number),
  });
  expect(approvals.decide("other-chat", request.id, true)).toBe(false);
  expect(approvals.decide(chat, randomUUID(), true)).toBe(false);
  await expect(readFile(calls)).rejects.toMatchObject({ code: "ENOENT" });
  expect(mocks.dispatcher).not.toHaveBeenCalled();
  expect(approvals.decide(chat, request.id, true)).toBe(true);
  expect(approvals.decide(chat, request.id, true)).toBe(false);
  await expect(run).resolves.toEqual({ action: actionName, status: 200 });
  expect(approvals.get(chat)).toBeNull();
  expect(await readFile(calls, "utf8")).toBe("called\n");
  expect(mocks.dispatcher).toHaveBeenCalledExactlyOnceWith({
    connect: { rejectUnauthorized: true },
  });
  agent.assertNoPendingInterceptors();
});

test.each(["denied", "cancelled"] as const)(
  "%s requests never read the token or field",
  async (decision) => {
    const { root, calls, token } = await fixture();
    // An unreadable token must not prevent the request from reaching review.
    await rm(token);
    const controller = new AbortController();
    const approvals = new OnePasswordApprovals(root);
    const run = approvals.request(chat, actionName, controller.signal);
    const { id } = await pending(approvals);
    if (decision === "denied") expect(approvals.decide(chat, id, false)).toBe(true);
    else approvals.cancel(chat);
    expect(approvals.decide(chat, id, true)).toBe(false);
    await expect(run).resolves.toEqual({ action: actionName, status: decision });
    await expect(readFile(calls)).rejects.toMatchObject({ code: "ENOENT" });
    expect(mocks.dispatcher).not.toHaveBeenCalled();
  },
);

test("expired requests cannot be approved or replayed, and do not resolve a field", async () => {
  vi.useFakeTimers();
  const target: OnePasswordTarget = { ...action, cli: "/usr/local/bin/op" };
  const load = vi.fn().mockResolvedValue(target);
  const send = vi.fn();
  const approvals = new OnePasswordApprovals("unused", load, send);
  const run = approvals.request(chat, actionName, signal);
  await Promise.resolve();
  const { id, expiresAt } = approvals.get(chat)!;
  vi.setSystemTime(expiresAt);
  expect(approvals.decide(chat, id, true)).toBe(false);
  await vi.runAllTimersAsync();
  await expect(run).resolves.toEqual({ action: actionName, status: "expired" });
  expect(load).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});

test.each([
  { url: "https://other.example/status" },
  { reference: `${reference}-different` },
  { method: "HEAD" },
])("a change to the approved binding %j fails before reading the field", async (change) => {
  const { root, calls, writeConfig } = await fixture();
  const approvals = new OnePasswordApprovals(root);
  const run = approvals.request(chat, actionName, signal);
  const { id } = await pending(approvals);
  await writeConfig(change);
  expect(approvals.decide(chat, id, true)).toBe(true);
  await expect(run).rejects.toThrow("1Password action unavailable or unconfirmed");
  await expect(readFile(calls)).rejects.toMatchObject({ code: "ENOENT" });
  expect(mocks.dispatcher).not.toHaveBeenCalled();
});

test.each([
  { url: "http://approved.example/status" },
  { url: "https://user:pass@approved.example/status" },
  { url: "https://approved.example/status?key=fixture" },
  { method: "POST" },
  { body: {} },
  { reference: `${reference}?attribute=otp` },
  { reference: "op://$VAULT/Some Item/credential" },
])("invalid configuration %j cannot queue a request", async (invalid) => {
  const { root, calls, writeConfig } = await fixture();
  await writeConfig(invalid);
  const approvals = new OnePasswordApprovals(root);
  await expect(approvals.request(chat, actionName, signal)).rejects.toThrow("unavailable");
  expect(approvals.get(chat)).toBeNull();
  await expect(readFile(calls)).rejects.toMatchObject({ code: "ENOENT" });
});

test("a public config or symlinked token fails closed", async () => {
  const { root, calls, config, token } = await fixture();
  const approvals = new OnePasswordApprovals(root);
  await chmod(config, 0o644);
  await expect(approvals.request(chat, actionName, signal)).rejects.toThrow("unavailable");
  expect(approvals.get(chat)).toBeNull();
  await chmod(config, 0o600);
  await rm(token);
  await symlink(config, token);
  const run = approvals.request(chat, actionName, signal);
  const { id } = await pending(approvals);
  expect(approvals.decide(chat, id, true)).toBe(true);
  await expect(run).rejects.toThrow("unavailable");
  await expect(readFile(calls)).rejects.toMatchObject({ code: "ENOENT" });
});

test.each(["fail", "invalid"] as const)(
  "CLI %s gives a generic error and sends no request",
  async (mode) => {
    const { root, calls } = await fixture(mode);
    const approvals = new OnePasswordApprovals(root);
    const run = approvals.request(chat, actionName, signal);
    const { id } = await pending(approvals);
    expect(approvals.decide(chat, id, true)).toBe(true);
    await expect(run).rejects.toEqual(
      new Error(
        "1Password action unavailable or unconfirmed. Check host configuration and the destination before requesting a new approval.",
      ),
    );
    expect(await readFile(calls, "utf8")).toBe("called\n");
    expect(mocks.dispatcher).not.toHaveBeenCalled();
  },
);

test("a redirect is not followed or returned and cannot be retried with the same approval", async () => {
  const { root, calls } = await fixture();
  const agent = mockHttp(302);
  const dispatch = vi.spyOn(agent, "dispatch");
  const approvals = new OnePasswordApprovals(root);
  const run = approvals.request(chat, actionName, signal);
  const { id } = await pending(approvals);
  expect(approvals.decide(chat, id, true)).toBe(true);
  await expect(run).rejects.toThrow("unavailable");
  expect(dispatch).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ origin: endpoint, path: "/status", method: "GET" }),
    expect.any(Object),
  );
  expect(approvals.decide(chat, id, true)).toBe(false);
  expect(await readFile(calls, "utf8")).toBe("called\n");
});

test("a disconnect after approval but before execution does not start a read", async () => {
  const target: OnePasswordTarget = { ...action, cli: "/usr/local/bin/op" };
  const controller = new AbortController();
  const send = vi.fn<typeof sendOnePasswordAction>();
  const approvals = new OnePasswordApprovals("unused", vi.fn().mockResolvedValue(target), send);
  const run = approvals.request(chat, actionName, controller.signal);
  const { id } = await pending(approvals);
  expect(approvals.decide(chat, id, true)).toBe(true);
  controller.abort();
  await expect(run).resolves.toEqual({ action: actionName, status: "cancelled" });
  expect(send).not.toHaveBeenCalled();
});

test("native tool exposes only the action input and only sanitized results; RPC disconnect cancels", async () => {
  const { root, calls } = await fixture();
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const register = {
    handle(contract: { name: string }, handler: (...args: never[]) => unknown) {
      handlers.set(contract.name, handler);
    },
    addHook: vi.fn(),
  } as unknown as PluginServerContext;
  const home = await mkdtemp(path.join(tmpdir(), "onepassword-host-"));
  roots.add(home);
  const state = path.join(home, "plugin-state");
  await mkdir(state);
  const local = path.join(state, "onepassword");
  await mkdir(local, { mode: 0o700 });
  for (const name of ["actions.json", "service-account-token"])
    await copyFile(path.join(root, name), path.join(local, name));
  vi.stubEnv("PASEO_HOME", home);
  const lifetime = new AbortController();
  const tool = registerOnePassword(register, lifetime.signal);
  expect(tool.input.safeParse({ action: actionName, reference }).success).toBe(false);
  expect(tool.input.safeParse({ action: actionName, agentId: chat }).success).toBe(false);
  const context = { agent: { id: chat }, signal } as Parameters<
    ReturnType<typeof defineAgentTool>["execute"]
  >[1];
  await expect(tool.execute({ action: actionName }, context)).resolves.toMatchObject({
    isError: true,
  });
  const client = new AbortController();
  const subscribe = handlers.get(onePasswordPending.name) as (
    input: object,
    context: { push: () => Promise<void>; signal: AbortSignal },
  ) => void;
  const notice = vi.fn().mockResolvedValue(undefined);
  subscribe({}, { push: notice, signal: client.signal });
  const get = handlers.get(onePasswordRequest.name) as (input: { agentId: string }) => {
    request: { id: string } | null;
  };
  const decide = handlers.get(decideOnePasswordRequest.name) as (input: {
    agentId: string;
    requestId: string;
    approve: boolean;
  }) => { accepted: boolean };
  const run = tool.execute({ action: actionName }, context);
  await vi.waitFor(() => expect(get({ agentId: chat }).request).not.toBeNull());
  const { id } = get({ agentId: chat }).request!;
  const dispatcher = mockHttp(401);
  expect(decide({ agentId: chat, requestId: id, approve: true })).toEqual({ accepted: true });
  await expect(run).resolves.toEqual({
    text: JSON.stringify({ action: actionName, status: 401 }),
    structuredContent: { action: actionName, status: 401 },
    isError: false,
  });
  dispatcher.assertNoPendingInterceptors();
  const next = tool.execute({ action: actionName }, context);
  await vi.waitFor(() => expect(get({ agentId: chat }).request).not.toBeNull());
  client.abort();
  await expect(next).resolves.toMatchObject({
    structuredContent: { status: "cancelled" },
    isError: true,
  });
  expect(await readFile(calls, "utf8")).toBe("called\n");
});
