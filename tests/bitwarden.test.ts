import { mkdtemp, rm, writeFile, chmod, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { BitwardenActions } from "../server/bitwarden.js";
import { bitwardenAgentTools } from "../server/bitwarden-tools.js";
import { Approvals } from "../server/approvals.js";
import { keywordOverviewUrl } from "../server/keyword-research.js";
import type { AgentToolContext } from "@getpaseo/plugin/server";

const secretId = "07fa3545-e43b-41c3-9df1-8259ee5344eb";
const usernameId = "a33ffcb5-3534-4a2d-9e4f-adac6e29ce47";
const fakeUsername = "fixture@example.test";
const fakeMachineToken = "fake-machine-token";
const fakeServiceToken = "fake-service-token";
const endpoint = "https://service.example/health";
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

async function fixture(
  serverUrl?: string,
  expectedOrigin = "https://vault.bitwarden.com",
  basic = false,
) {
  const directory = await mkdtemp(path.join(tmpdir(), "bitwarden-test-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const cli = path.join(directory, "bws");
  await writeFile(
    cli,
    `#!/bin/sh
[ "$1" = secret ] || { [ "$1" = project ] && [ "$2" = list ]; } || exit 1
case "$BWS_ACCESS_TOKEN" in
  '${fakeMachineToken}') ;;
  *) exit 1 ;;
esac
case "$2" in
  list) config="\${8}" ;;
  get) config="\${9}" ;;
  *) exit 1 ;;
esac
/usr/bin/grep -Fxq 'server_base = "${expectedOrigin}"' "$config" || exit 1
/usr/bin/grep -Fxq 'state_opt_out = "true"' "$config" || exit 1
[ "$1" != project ] || { printf '%s' '[]'; exit 0; }
if [ "$2" = list ]; then
  printf '%s' '${JSON.stringify([{ id: secretId, key: "Service health", value: fakeServiceToken }, ...(basic ? [{ id: usernameId, key: "Login" }] : [])])}'
  exit 0
fi
if [ "$2" = get ] && [ "$3" = '${usernameId}' ] && [ '${basic}' = true ]; then
  printf '%s' '${JSON.stringify({ id: usernameId, value: fakeUsername })}'
  exit 0
fi
[ "$2" = get ] && [ "$3" = '${secretId}' ] || exit 1
printf '%s' '${JSON.stringify({ id: secretId, value: fakeServiceToken })}'
`,
    { mode: 0o700 },
  );
  const runner = path.join(directory, "runner");
  const configFile = path.join(directory, "actions.json");
  const credentialRunner = async (mode = "valid") => {
    const suffix = mode === "valid" ? fakeMachineToken : "invalid-fixture-token";
    await writeFile(
      runner,
      `#!/bin/sh
  [ "\${BWS_ACCESS_TOKEN+x}" != x ] || exit 1
  BWS_ACCESS_TOKEN='${suffix}' exec "$@"
  `,
      { mode: 0o700 },
    );
  };
  const configureConnection = async (mode: "valid" | "invalid" | "unconfigured") => {
    const config = JSON.parse(await readFile(configFile, "utf8"));
    if (mode === "unconfigured") delete config.credentialRunner;
    else {
      await credentialRunner(mode);
      config.credentialRunner = runner;
    }
    await writeFile(configFile, JSON.stringify(config), { mode: 0o600 });
  };
  await credentialRunner();
  await writeFile(
    configFile,
    JSON.stringify({
      cli,
      credentialRunner: runner,
      serverUrl,
      actions: { health: { secretId, url: endpoint } },
    }),
    { mode: 0o600 },
  );
  const request = vi.fn<typeof fetch>(
    async () =>
      new Response(fakeServiceToken, {
        status: 200,
        headers: { "X-Private": fakeServiceToken },
      }),
  );
  const actions = new BitwardenActions(directory, request);
  const approvals = new Approvals(actions);
  cleanups.push(async () => {
    approvals.close();
    actions.close();
  });
  return { actions, request, directory, cli, runner, configureConnection, approvals };
}

const choice = { secretId, action: "health" };
const signal = new AbortController().signal;

function context(id: string) {
  return { agent: { id }, signal } as AgentToolContext;
}

test("the picker gets eligible names and IDs without credential fields; grants are chat-specific", async () => {
  const { actions, approvals, request } = await fixture();
  const catalog = await actions.catalog();
  expect(catalog).toEqual({
    connected: true,
    accessible: 1,
    configured: 1,
    secrets: [{ secretId, name: "Service health", actions: ["health"] }],
    entries: [
      {
        ...choice,
        name: "Service health",
        origin: "https://service.example",
        method: "HEAD",
        url: endpoint,
        auth: "bearer",
        credentialIds: [secretId],
        revision: expect.any(String),
      },
    ],
  });
  expect(JSON.stringify(catalog)).not.toMatch(/fake-(machine|service)-token/);
  const [list, run] = bitwardenAgentTools(approvals);
  expect(await run.execute(choice, context("chat-a"))).toEqual({
    text: "No usable approval for this action in this chat. Use bitwarden_request_approval to request this action in the Secrets picker.",
    isError: true,
  });
  const approved = approvals.add("chat-a", choice, await actions.eligible(choice));
  expect(approved.expiresAt).toBeGreaterThan(Date.now());
  expect((await list.execute({}, context("chat-b"))).structuredContent).toEqual({ approvals: [] });
  expect((await run.execute(choice, context("chat-b"))).isError).toBe(true);
  expect(run.input.safeParse({ ...choice, url: "https://elsewhere.example" }).success).toBe(false);
  expect(run.input.safeParse({ ...choice, agentId: "chat-a" }).success).toBe(false);
  expect((await list.execute({}, context("chat-a"))).structuredContent).toEqual({
    approvals: [{ ...choice, ...approved }],
  });
  const result = await run.execute(choice, context("chat-a"));
  expect(result.structuredContent).toEqual({ status: 200 });
  expect(JSON.stringify(result)).not.toMatch(/fake-(machine|service)-token/);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    expect.objectContaining({
      method: "HEAD",
      redirect: "error",
      headers: { Authorization: `Bearer ${fakeServiceToken}` },
    }),
  );
  expect(approvals.revoke("chat-a", choice)).toBe(true);
  expect((await run.execute(choice, context("chat-a"))).isError).toBe(true);
});

test("a custom server origin is written into the isolated profile without enabling CLI state", async () => {
  const origin = "https://vault.bitwarden.eu";
  const { actions } = await fixture(`${origin}/`, origin);
  await expect(actions.catalog()).resolves.toMatchObject({ accessible: 1 });
});

test("expired and archived approvals fail closed", async () => {
  const { actions, approvals, request } = await fixture();
  const target = await actions.eligible(choice);
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    approvals.add("chat-a", choice, target);
    vi.advanceTimersByTime(600_000);
    await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow(
      "No usable approval for this action in this chat",
    );
    approvals.add("chat-a", choice, target);
    approvals.revokeAgent("chat-a");
    expect(approvals.list("chat-a")).toEqual({ request: null, approvals: [] });
    expect(request).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("configuration edits, inaccessible IDs, unsafe files and CLI errors fail closed", async () => {
  const { actions, approvals, request, directory, cli, runner, configureConnection } =
    await fixture();
  await expect(actions.eligible({ ...choice, action: "constructor" })).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: { health: { secretId, url: "https://elsewhere.example" } },
    }),
  );
  await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  const configFile = path.join(directory, "actions.json");
  await chmod(configFile, 0o644);
  await expect(actions.catalog()).rejects.toThrow("Bitwarden operation unavailable");
  await chmod(configFile, 0o600);
  await configureConnection("unconfigured");
  await expect(actions.catalog()).resolves.toEqual({
    connected: false,
    accessible: 0,
    configured: 1,
    secrets: [],
    entries: [],
  });
  await configureConnection("valid");
  await writeFile(cli, '#!/bin/sh\nprintf "%s" "$BWS_ACCESS_TOKEN" >&2\nexit 1\n');
  await expect(actions.catalog()).rejects.toThrow(
    /^Bitwarden operation unavailable\. Check the approval, host configuration, and Bitwarden access\.$/,
  );
  expect(request).not.toHaveBeenCalled();
});

test("a Basic-auth POST sends a fixed JSON body and releases only HTTP status, once per approval", async () => {
  const { directory, cli, runner } = await fixture(undefined, "https://vault.bitwarden.com", true);
  const url = "https://service.example/jobs";
  const body = { job: "check" };
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: {
        job: {
          secretId,
          url,
          method: "POST",
          auth: { type: "basic", usernameSecretId: usernameId },
          body,
        },
      },
    }),
    { mode: 0o600 },
  );
  const providerBody = JSON.stringify({ echoed: fakeServiceToken, login: fakeUsername });
  const request = vi.fn<typeof fetch>(async () => new Response(providerBody, { status: 200 }));
  const actions = new BitwardenActions(directory, request);
  const approvals = new Approvals(actions);
  try {
    const job = { secretId, action: "job" };
    const target = await actions.eligible(job);
    approvals.add("chat-a", job, target);
    const [, run] = bitwardenAgentTools(approvals);
    const result = await run.execute(job, context("chat-a"));
    expect(result.structuredContent).toEqual({ status: 200 });
    expect(JSON.stringify(result)).not.toMatch(/fake-(machine|service)-token|fixture@example/);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      url,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(body),
        redirect: "error",
        headers: expect.objectContaining({
          Authorization: `Basic ${Buffer.from(`${fakeUsername}:${fakeServiceToken}`).toString("base64")}`,
        }),
      }),
    );
    expect((await run.execute(job, context("chat-a"))).isError).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    approvals.close();
    actions.close();
  }
});

test("the catalog distinguishes a connected host with no actions from inaccessible credentials", async () => {
  const { actions, directory, cli, runner } = await fixture();
  const file = path.join(directory, "actions.json");
  await writeFile(file, JSON.stringify({ cli, credentialRunner: runner, actions: {} }));
  await expect(actions.catalog()).resolves.toEqual({
    connected: true,
    accessible: 1,
    configured: 0,
    secrets: [{ secretId, name: "Service health", actions: [] }],
    entries: [],
  });
  await writeFile(
    file,
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: { health: { secretId: usernameId, url: endpoint } },
    }),
  );
  await expect(actions.catalog()).resolves.toEqual({
    connected: true,
    accessible: 1,
    configured: 1,
    secrets: [{ secretId, name: "Service health", actions: [] }],
    entries: [],
  });
});

test("the connect list returns sorted names and IDs, with the actions that use each, and no values", async () => {
  const { actions, directory, cli, runner, configureConnection } = await fixture(
    undefined,
    undefined,
    true,
  );
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({ cli, credentialRunner: runner, actions: {} }),
  );
  await expect(actions.secrets()).resolves.toEqual({
    secrets: [
      { secretId: usernameId, name: "Login", actions: [] },
      { secretId, name: "Service health", actions: [] },
    ],
  });
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: {
        health: {
          secretId,
          url: endpoint,
          auth: { type: "basic", usernameSecretId: usernameId },
        },
      },
    }),
  );
  const { secrets } = await actions.secrets();
  expect(secrets.map(({ actions: used }) => used)).toEqual([["health"], ["health"]]);
  expect(JSON.stringify(secrets)).not.toMatch(/fake-(machine|service)-token/);
  await configureConnection("unconfigured");
  await expect(actions.secrets()).resolves.toEqual({ secrets: null });
});

test("a Worker binding uses two explicit Secrets Manager records and consumes its approval", async () => {
  const { directory, cli, runner, actions, approvals, request } = await fixture(
    undefined,
    "https://vault.bitwarden.com",
    true,
  );
  const url = `https://api.cloudflare.com/client/v4/accounts/${"a".repeat(32)}/workers/scripts/test-staging/secrets`;
  const workerChoice = { secretId, action: "worker-key" };
  const auth = {
    type: "cloudflare-worker-secret",
    tokenSecretId: usernameId,
    binding: "INKBOX_VOICE_SIGNING_KEY",
  };
  const file = path.join(directory, "actions.json");
  const configure = (destination: string) =>
    writeFile(
      file,
      JSON.stringify({
        cli,
        credentialRunner: runner,
        actions: { [workerChoice.action]: { secretId, url: destination, method: "PUT", auth } },
      }),
    );
  await configure(url);
  expect((await actions.catalog()).entries[0]).toMatchObject({
    binding: auth.binding,
    credentialIds: [secretId, usernameId],
  });
  const [, run] = bitwardenAgentTools(approvals);
  expect((await run.execute(workerChoice, context("chat-a"))).isError).toBe(true);
  approvals.add("chat-a", workerChoice, await actions.eligible(workerChoice));
  const result = await run.execute(workerChoice, context("chat-a"));
  expect(result.structuredContent).toEqual({ status: 200 });
  expect(JSON.stringify(result)).not.toContain(fakeServiceToken);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    url,
    expect.objectContaining({
      method: "PUT",
      redirect: "error",
      headers: { Authorization: `Bearer ${fakeUsername}`, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "secret_text", name: auth.binding, text: fakeServiceToken }),
    }),
  );
  expect((await run.execute(workerChoice, context("chat-a"))).isError).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  for (const invalid of [
    url.replace("api.cloudflare.com", "example.test"),
    `${url}?redirect=other`,
  ]) {
    await configure(invalid);
    await expect(actions.eligible(workerChoice)).rejects.toThrow();
  }
});

test("Firecrawl search uses one approved fixed query and returns only bounded public metadata", async () => {
  const { directory, cli, runner, actions, approvals, request } = await fixture();
  const searchChoice = { secretId, action: "firecrawl-search" };
  const query = "open source home health agency software";
  const url = "https://api.firecrawl.dev/v2/search";
  const configFile = path.join(directory, "actions.json");
  const auth = { type: "firecrawl-search", query };
  const configure = (action: Record<string, unknown>) =>
    writeFile(
      configFile,
      JSON.stringify({ cli, credentialRunner: runner, actions: { [searchChoice.action]: action } }),
    );
  const target = { secretId, url, method: "POST", auth };
  await configure(target);
  const catalog = await actions.catalog();
  expect(catalog.entries[0]).toMatchObject({ query, url, auth: "firecrawl-search" });
  await expect(approvals.run("chat", searchChoice, signal)).rejects.toThrow("No usable approval");
  expect(request).not.toHaveBeenCalled();
  approvals.add("chat", searchChoice, await actions.eligible(searchChoice));
  request.mockResolvedValueOnce(
    Response.json({
      success: true,
      data: {
        web: [
          {
            url: "https://example.org/repo?q=tracking#part",
            title: "Example\nProject",
            description: "x".repeat(410),
            markdown: fakeServiceToken,
          },
          { url: "javascript:alert(0)", title: "unsafe" },
          { url: "https://user:password@example.org/", title: "unsafe" },
          { url: "https://example.org/echo", description: "x".repeat(410) + fakeServiceToken },
        ],
        raw: fakeServiceToken,
      },
    }),
  );
  expect(await approvals.run("chat", searchChoice, signal)).toEqual({
    status: 200,
    results: [
      { url: "https://example.org/repo", title: "Example Project", description: "x".repeat(400) },
    ],
  });
  expect(request).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      redirect: "error",
      method: "POST",
      headers: expect.objectContaining({ Authorization: `Bearer ${fakeServiceToken}` }),
      body: JSON.stringify({ query, limit: 10, sources: ["web"] }),
    }),
  );
  await expect(approvals.run("chat", searchChoice, signal)).rejects.toThrow("No usable approval");
  approvals.add("chat", searchChoice, await actions.eligible(searchChoice));
  request.mockResolvedValueOnce(new Response("x".repeat(128 * 1024 + 1)));
  await expect(approvals.run("chat", searchChoice, signal)).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  approvals.add("chat", searchChoice, await actions.eligible(searchChoice));
  await configure({ ...target, auth: { ...auth, query: "different query" } });
  await expect(approvals.run("chat", searchChoice, signal)).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  await configure({ ...target, url: `${url}?redirect=anything` });
  await expect(actions.eligible(searchChoice)).rejects.toThrow("Bitwarden operation unavailable");
  expect(request).toHaveBeenCalledTimes(2);
});

test("approving resumes the exact waiting tool once, without using unrelated approvals", async () => {
  const { actions, approvals, request } = await fixture();
  const [list, run, ask] = bitwardenAgentTools(approvals);
  const other = { ...choice, action: "other" };
  approvals.add("chat-a", other, "other-revision");
  const pending = ask.execute({ action: "health" }, context("chat-a"));
  await vi.waitFor(() => expect(approvals.pendingAgents()).toEqual({ agentIds: ["chat-a"] }));
  const { id, revision } = approvals.list("chat-a").request!;
  expect(ask.input.safeParse({ action: "health", agentId: "chat-b" }).success).toBe(false);
  expect((await ask.execute({ action: "unknown" }, context("chat-a"))).isError).toBe(true);
  expect((await ask.execute({ action: "health" }, context("chat-a"))).isError).toBe(true);
  expect(() => approvals.approveRequest("chat-b", id, choice, revision)).toThrow();
  expect(() => approvals.approveRequest("chat-a", id, other, revision)).toThrow();
  expect(() =>
    approvals.approveRequest("chat-a", id, { ...choice, secretId: usernameId }, revision),
  ).toThrow();
  expect(() => approvals.add("chat-a", choice, revision)).toThrow();
  expect((await run.execute(choice, context("chat-a"))).isError).toBe(true);
  expect(request).not.toHaveBeenCalled();
  approvals.approveRequest("chat-a", id, choice, await actions.eligible(choice));
  expect(() => approvals.approveRequest("chat-a", id, choice, revision)).toThrow();
  expect((await run.execute(choice, context("chat-a"))).isError).toBe(true);
  expect((await pending).structuredContent).toEqual({ action: "health", status: 200 });
  expect(approvals.list("chat-a").request).toBeNull();
  expect((await list.execute({}, context("chat-a"))).structuredContent).toEqual({
    approvals: [expect.objectContaining(other)],
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("a retry with an unrelated Bitwarden ID fails before approval or dispatch", async () => {
  const { actions, approvals, directory, cli, runner, request } = await fixture(
    undefined,
    undefined,
    true,
  );
  const action = "dataforseo-keyword-overview";
  const unrelatedId = "82b1a821-b922-429f-9129-be6fbea4dc7d";
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: {
        [action]: {
          secretId,
          url: keywordOverviewUrl,
          method: "POST",
          auth: { type: "dataforseo-keyword-overview", usernameSecretId: usernameId },
        },
      },
    }),
  );
  const [, run, ask] = bitwardenAgentTools(approvals);
  const wrong = { action, secretId: unrelatedId };
  const mismatch = {
    text: "Record doesn't authenticate DataForSEO.",
    isError: true,
  };
  expect(await run.execute(wrong, context("chat-a"))).toEqual(mismatch);
  expect(await ask.execute(wrong, context("chat-a"))).toEqual(mismatch);
  expect(approvals.pendingAgents()).toEqual({ agentIds: [] });
  expect(request).not.toHaveBeenCalled();

  expect(await run.execute({ action, secretId: usernameId }, context("chat-a"))).toEqual({
    text: expect.stringContaining("secondary credential"),
    isError: true,
  });
  const result = ask.execute({ action, secretId: usernameId }, context("chat-a"));
  await vi.waitFor(() => expect(approvals.pendingAgents()).toEqual({ agentIds: ["chat-a"] }));
  expect(request).not.toHaveBeenCalled();
  const { id } = approvals.list("chat-a").request!;
  expect(approvals.deny("chat-a", id)).toBe(true);
  expect((await result).structuredContent).toEqual({ action, status: "denied" });
  expect(request).not.toHaveBeenCalled();
  expect(await actions.eligible({ action, secretId })).toEqual(expect.any(String));
});

test("denial unblocks the agent without a request, and stale clicks cannot approve a new call", async () => {
  const { approvals, request } = await fixture();
  const rejected = approvals.request("chat", "health", signal);
  await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
  const first = approvals.list("chat").request!;
  expect(approvals.deny("another-chat", first.id)).toBe(false);
  expect(approvals.deny("chat", first.id)).toBe(true);
  await expect(rejected).resolves.toEqual({ action: "health", status: "denied" });
  const controller = new AbortController();
  const next = approvals.request("chat", "health", controller.signal);
  await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
  expect(approvals.deny("chat", first.id)).toBe(false);
  expect(() => approvals.approveRequest("chat", first.id, choice, first.revision)).toThrow();
  controller.abort();
  await expect(next).resolves.toEqual({ action: "health", status: "cancelled" });
  expect(approvals.pendingAgents()).toEqual({ agentIds: [] });
  expect(request).not.toHaveBeenCalled();
});

test("the pending badge clears when the request expires or credentials are replaced", async () => {
  const { approvals, request } = await fixture();
  const seen = vi.fn(() => approvals.pendingAgents());
  const stop = approvals.subscribe(seen);
  const clock = vi.spyOn(Date, "now");
  try {
    const pending = approvals.request("chat", "health", signal);
    await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
    const expired = approvals.list("chat").request!;
    clock.mockReturnValue(expired.expiresAt);
    expect(() => approvals.approveRequest("chat", expired.id, choice, expired.revision)).toThrow();
    await expect(pending).resolves.toEqual({ action: "health", status: "expired" });
    clock.mockRestore();
    const replaced = approvals.request("chat", "health", signal);
    await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
    approvals.clear();
    await expect(replaced).resolves.toEqual({ action: "health", status: "cancelled" });
    expect(seen.mock.results.map(({ value }) => value.agentIds)).toEqual([
      [],
      ["chat"],
      [],
      ["chat"],
      [],
    ]);
    expect(request).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    stop();
  }
});

test("one approval sends at most one read even across concurrent runs", async () => {
  const { actions, approvals, request } = await fixture();
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  const outcomes = await Promise.allSettled([
    approvals.run("chat-a", choice, signal),
    approvals.run("chat-a", choice, signal),
  ]);
  expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(1);
  expect(approvals.list("chat-a").approvals[0]).toMatchObject({ used: true, outcome: 200 });
  request.mockRejectedValueOnce(new Error("connection lost"));
  approvals.add("chat-a", choice, target);
  await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow();
  await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
  expect(approvals.list("chat-a").approvals[0]).toMatchObject({ used: true, outcome: "no-result" });
});

test("an unsupported action does not block connecting or approving a valid neighbor", async () => {
  const { actions, approvals, request, directory, cli, runner } = await fixture();
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      credentialRunner: runner,
      actions: {
        health: { secretId, url: endpoint },
        unsupported: { secretId, url: endpoint, auth: { type: "unsupported" } },
        malformed: { secretId, url: "http://service.example/health" },
      },
    }),
    { mode: 0o600 },
  );
  const result = await actions.catalog();
  expect(result).toMatchObject({ connected: true, configured: 1, invalidActions: 2 });
  expect(result.entries.map(({ action }) => action)).toEqual(["health"]);
  await expect(approvals.request("chat-a", "unsupported", signal)).rejects.toThrow();
  await expect(actions.eligible({ secretId, action: "malformed" })).rejects.toThrow();
  approvals.add("chat-a", choice, await actions.eligible(choice));
  await expect(approvals.run("chat-a", choice, signal)).resolves.toEqual({ status: 200 });
  expect(request).toHaveBeenCalledTimes(1);
});

test("connection status verifies the credential runner without returning metadata", async () => {
  const { actions, configureConnection } = await fixture();
  await expect(actions.connectionStatus()).resolves.toEqual({ connected: true });
  await configureConnection("unconfigured");
  await expect(actions.connectionStatus()).resolves.toEqual({ connected: false });
  await configureConnection("invalid");
  await expect(actions.connectionStatus()).rejects.toThrow("Bitwarden operation unavailable");
});

const dynamicSearch = {
  secretId,
  url: "https://api.firecrawl.dev/v2/search",
  method: "POST",
  auth: { type: "firecrawl-search", queryFromRequest: true },
};
const dynamicChoice = { secretId, action: "firecrawl-search" };

async function searchFixture() {
  const setup = await fixture();
  const configure = (action = dynamicSearch) =>
    writeFile(
      path.join(setup.directory, "actions.json"),
      JSON.stringify({
        cli: setup.cli,
        credentialRunner: setup.runner,
        actions: {
          [dynamicChoice.action]: {
            ...action,
            aliases: ["web research"],
            description: "Search the web.",
          },
          preset: {
            ...dynamicSearch,
            auth: { type: "firecrawl-search", query: "private preset text" },
          },
          hidden: { ...dynamicSearch, secretId: usernameId },
        },
      }),
    );
  await configure();
  return { ...setup, configure };
}

test("discovery matches service, aliases, and credential names without exposing IDs or preset inputs", async () => {
  const { approvals, request, configureConnection } = await searchFixture();
  const [, , , find] = bitwardenAgentTools(approvals);
  const results = await find.execute({ lookup: "Firecrawl" }, context("chat"));
  expect(results.structuredContent).toEqual({
    status: "matched",
    truncated: false,
    matches: [
      {
        action: dynamicChoice.action,
        service: "Firecrawl",
        method: "POST",
        description: "Search the web.",
        inputs: [{ name: "query", type: "string", required: true, maxLength: 500 }],
      },
      {
        action: "preset",
        service: "Firecrawl",
        method: "POST",
        description: expect.any(String),
        inputs: [],
      },
    ],
  });
  for (const lookup of ["FIRECRAWL_SEARCH", "Web Research", "Service health"]) {
    expect((await find.execute({ lookup }, context("chat"))).structuredContent).toMatchObject({
      status: "matched",
    });
  }
  expect(
    (await find.execute({ lookup: "Firecrawl", secretId: usernameId }, context("chat")))
      .structuredContent,
  ).toEqual({ status: "no_match", matches: [], truncated: false });
  expect(JSON.stringify(results)).not.toContain(secretId);
  expect(JSON.stringify(results)).not.toContain("private preset text");
  expect(JSON.stringify(results)).not.toContain(fakeServiceToken);
  expect(request).not.toHaveBeenCalled();
  expect(approvals.pendingAgents()).toEqual({ agentIds: [] });
  await configureConnection("unconfigured");
  expect(
    (await find.execute({ lookup: "Firecrawl" }, context("chat"))).structuredContent,
  ).toMatchObject({ status: "not_connected" });
});

test("the exact reviewed Firecrawl query is sent only after one-use approval", async () => {
  const { actions, approvals, request } = await searchFixture();
  const [, run, ask] = bitwardenAgentTools(approvals);
  const query = "Paseo secret manager plugin naming ideas";
  const action = dynamicChoice.action;
  expect((await ask.execute({ action }, context("chat"))).text).toMatch(/requires a search query/);
  expect(
    (await ask.execute({ action: "preset", inputs: { query } }, context("chat"))).text,
  ).toMatch(/does not accept a custom query/);
  expect(
    ask.input.safeParse({ action, inputs: { query, url: "https://untrusted.example" } }).success,
  ).toBe(false);
  expect(ask.input.safeParse({ action, inputs: { query: "x".repeat(501) } }).success).toBe(false);
  expect(ask.input.safeParse({ action, inputs: { query: "bad\u202einput" } }).success).toBe(false);
  await expect(actions.eligible(dynamicChoice)).rejects.toThrow();
  const pending = ask.execute({ action, inputs: { query } }, context("chat"));
  await vi.waitFor(() =>
    expect(approvals.list("chat").request).toMatchObject({ inputs: { query } }),
  );
  const review = approvals.list("chat").request!;
  const catalog = await actions.catalog();
  expect(catalog.entries.find((entry) => entry.action === action)).toMatchObject({
    queryFromRequest: true,
    revision: review.revision,
  });
  const altered = await actions.eligible(
    dynamicChoice,
    { query: "different query" },
    review.revision,
  );
  expect(() => approvals.approveRequest("chat", review.id, dynamicChoice, altered)).toThrow();
  expect((await run.execute(dynamicChoice, context("chat"))).isError).toBe(true);
  expect(request).not.toHaveBeenCalled();
  const approved = await actions.eligible(dynamicChoice, { query }, review.revision);
  request.mockResolvedValueOnce(Response.json({ success: true, data: { web: [] } }));
  approvals.approveRequest("chat", review.id, dynamicChoice, approved);
  expect((await pending).structuredContent).toEqual({ action, status: 200, results: [] });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    dynamicSearch.url,
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      body: JSON.stringify({ query, limit: 10, sources: ["web"] }),
    }),
  );
  expect((await run.execute(dynamicChoice, context("chat"))).isError).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});

test("a pending Firecrawl tool expires before the host timeout without sending the query", async () => {
  const { actions, approvals, request } = await searchFixture();
  const [, , ask] = bitwardenAgentTools(approvals);
  const action = dynamicChoice.action;
  const inputs = { query: 'Paseo "Secret Pass" naming conflicts' };
  const started = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(started);
  try {
    const pending = ask.execute({ action, inputs }, context("chat"));
    await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
    const review = approvals.list("chat").request!;
    expect(review.expiresAt).toBe(started + 4 * 60_000);
    expect(review.inputs).toEqual(inputs);
    const target = await actions.eligible(dynamicChoice, inputs, review.revision);
    clock.mockReturnValue(review.expiresAt);
    expect(() => approvals.approveRequest("chat", review.id, dynamicChoice, target)).toThrow();
    await expect(pending).resolves.toEqual({
      text: expect.stringContaining("No request was sent"),
      structuredContent: { action, status: "expired" },
    });
    expect(approvals.pendingAgents()).toEqual({ agentIds: [] });
    expect(approvals.list("chat").approvals).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});

test("a denied query or changed configuration never sends the proposed search", async () => {
  const { actions, approvals, request, configure } = await searchFixture();
  const inputs = { query: "naming research" };
  const ask = () => approvals.request("chat", dynamicChoice.action, signal, undefined, inputs);
  const review = async () => {
    await vi.waitFor(() => expect(approvals.list("chat").request).not.toBeNull());
    return approvals.list("chat").request!;
  };
  const denied = ask();
  expect(approvals.deny("chat", (await review()).id)).toBe(true);
  await expect(denied).resolves.toMatchObject({ status: "denied" });
  const stale = ask();
  const { id, revision } = await review();
  const target = await actions.eligible(dynamicChoice, inputs, revision);
  // Simulate a host edit between the approval eligibility check and dispatch.
  await configure({ ...dynamicSearch, auth: { ...dynamicSearch.auth, queryFromRequest: false } });
  await expect(actions.eligible(dynamicChoice, inputs, revision)).rejects.toThrow();
  approvals.approveRequest("chat", id, dynamicChoice, target);
  await expect(stale).rejects.toThrow("Bitwarden operation unavailable");
  expect(request).not.toHaveBeenCalled();
});

test("Connect verifies the host credential before enabling Keychain-backed actions", async () => {
  const { directory, runner, configureConnection, request } = await fixture();
  await configureConnection("unconfigured");
  const keychain = vi.fn((cli: string, args: string[]) => ({ file: runner, args: [cli, ...args] }));
  const actions = new BitwardenActions(directory, request, keychain);
  try {
    await expect(actions.connectionStatus()).resolves.toEqual({ connected: false });
    await expect(actions.secrets()).resolves.toEqual({ secrets: null });
    expect(keychain).not.toHaveBeenCalled();
    await writeFile(runner, "#!/bin/sh\nexit 1\n");
    await expect(actions.connect(signal)).rejects.toThrow("Bitwarden operation unavailable");
    await expect(actions.connectionStatus()).resolves.toEqual({ connected: false });
    await configureConnection("valid");
    await configureConnection("unconfigured");
    await expect(actions.connect(signal)).resolves.toEqual({ status: "connected" });
    await expect(actions.catalog()).resolves.toMatchObject({ connected: true, accessible: 1 });
    expect(request).not.toHaveBeenCalled();
    const approvals = new Approvals(actions);
    try {
      await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow("No usable approval");
      expect(request).not.toHaveBeenCalled();
      approvals.add("chat-a", choice, await actions.eligible(choice));
      await expect(approvals.run("chat-a", choice, signal)).resolves.toEqual({ status: 200 });
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      approvals.close();
    }
    actions.invalidateCredentials();
    await expect(actions.connectionStatus()).resolves.toEqual({ connected: false });
  } finally {
    actions.close();
  }
});

test("Connect uses the configured runner instead of the Keychain fallback", async () => {
  const { directory, request } = await fixture();
  const keychain = vi.fn(() => {
    throw new Error("unexpected fallback");
  });
  const actions = new BitwardenActions(directory, request, keychain);
  try {
    await expect(actions.connect(signal)).resolves.toEqual({ status: "connected" });
    expect(keychain).not.toHaveBeenCalled();
  } finally {
    actions.close();
  }
});

test("first Connect opens one host setup prompt and verifies the saved credential", async () => {
  const { directory, runner, configureConnection, request } = await fixture();
  await configureConnection("unconfigured");
  await writeFile(runner, "#!/bin/sh\nexit 1\n");
  const keychain = (cli: string, args: string[]) => ({ file: runner, args: [cli, ...args] });
  let finish!: (result: "saved") => void;
  const setup = vi.fn(
    () =>
      new Promise<"saved">((resolve) => {
        finish = resolve;
      }),
  );
  const actions = new BitwardenActions(directory, request, keychain, setup);
  try {
    await expect(actions.connect(signal, true)).resolves.toEqual({ status: "unavailable" });
    expect(setup).not.toHaveBeenCalled();
    await expect(actions.connect(signal)).resolves.toEqual({ status: "setup_open" });
    await expect(actions.connect(signal)).resolves.toEqual({ status: "setup_open" });
    await vi.waitFor(() => expect(setup).toHaveBeenCalledTimes(1));
    await expect(actions.catalog()).resolves.toMatchObject({ connected: false });
    await configureConnection("valid");
    await configureConnection("unconfigured");
    finish("saved");
    await vi.waitFor(async () => {
      await expect(actions.connect(signal, true)).resolves.toEqual({ status: "connected" });
    });
    await expect(actions.catalog()).resolves.toMatchObject({ connected: true, accessible: 1 });
    expect(request).not.toHaveBeenCalled();
  } finally {
    actions.close();
  }
});

test("cancelling native setup does not enable access", async () => {
  const { directory, runner, configureConnection, request } = await fixture();
  await configureConnection("unconfigured");
  await writeFile(runner, "#!/bin/sh\nexit 1\n");
  const keychain = (cli: string, args: string[]) => ({ file: runner, args: [cli, ...args] });
  const actions = new BitwardenActions(directory, request, keychain, async () => "cancelled");
  try {
    await expect(actions.connect(signal)).resolves.toEqual({ status: "setup_open" });
    await vi.waitFor(async () => {
      await expect(actions.connect(signal, true)).resolves.toEqual({ status: "cancelled" });
    });
    await expect(actions.secrets()).resolves.toEqual({ secrets: null });
    expect(request).not.toHaveBeenCalled();
  } finally {
    actions.close();
  }
});
