import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { BitwardenActions } from "../server/bitwarden.js";
import { bitwardenAgentTools } from "../server/bitwarden-tools.js";
import { Approvals } from "../server/approvals.js";
import { sealBytes } from "../shared/sealing.js";
import { TokenSubmissions } from "../server/token-submissions.js";
import type { AgentToolContext } from "@getpaseo/plugin/server";

const secretId = "07fa3545-e43b-41c3-9df1-8259ee5344eb";
const usernameId = "a33ffcb5-3534-4a2d-9e4f-adac6e29ce47";
const fakeUsername = "fixture@example.test";
const fakeMachineToken = "fake-machine-token";
const newToken = "fake-new-token";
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
  '${fakeMachineToken}'|'${newToken}') ;;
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
  const token = { value: fakeMachineToken };
  const tokens = {
    read: async () => token.value,
    save: async (value: string) => {
      token.value = value;
    },
  };
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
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
  const actions = new BitwardenActions(directory, tokens, request);
  const approvals = new Approvals(actions);
  cleanups.push(async () => {
    approvals.close();
    actions.close();
  });
  return { actions, request, directory, cli, token, tokens, approvals };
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
    text: "No usable approval for this action in this chat. Approve it in the Bitwarden composer picker.",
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
  await expect(actions.saveToken(newToken, () => {})).resolves.toEqual({
    accessible: 1,
    secrets: [{ secretId, name: "Service health", actions: ["health"] }],
  });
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
  const { actions, approvals, request, directory, cli, token } = await fixture();
  await expect(actions.eligible({ ...choice, action: "constructor" })).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({ cli, actions: { health: { secretId, url: "https://elsewhere.example" } } }),
  );
  await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow(
    "Bitwarden operation unavailable",
  );
  const configFile = path.join(directory, "actions.json");
  await chmod(configFile, 0o644);
  await expect(actions.catalog()).rejects.toThrow("Bitwarden operation unavailable");
  await chmod(configFile, 0o600);
  token.value = "";
  await expect(actions.catalog()).resolves.toEqual({
    connected: false,
    accessible: 0,
    configured: 1,
    secrets: [],
    entries: [],
  });
  token.value = fakeMachineToken;
  await writeFile(cli, '#!/bin/sh\nprintf "%s" "$BWS_ACCESS_TOKEN" >&2\nexit 1\n');
  await expect(actions.catalog()).rejects.toThrow(
    /^Bitwarden operation unavailable\. Check the approval, host configuration, and Bitwarden access\.$/,
  );
  expect(request).not.toHaveBeenCalled();
});

test("saved machine tokens are sealed, validated before storage and clear pending approvals", async () => {
  const { actions, approvals, token, tokens } = await fixture();
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  const submissions = new TokenSubmissions();
  const ticket = submissions.begin();
  const envelope = sealBytes(ticket, new TextEncoder().encode(newToken));
  expect(JSON.stringify(envelope)).not.toContain(newToken);
  const rejectedTicket = submissions.begin();
  const rejectedEnvelope = sealBytes(
    rejectedTicket,
    new TextEncoder().encode("fake-invalid-token"),
  );
  const persist = (value: string) => actions.saveToken(value, () => approvals.clear());
  await expect(submissions.complete(rejectedTicket.id, rejectedEnvelope, persist)).rejects.toThrow(
    "Could not save the machine access token",
  );
  expect(token.value).toBe(fakeMachineToken);
  expect(approvals.list("chat-a").approvals).toHaveLength(1);
  const save = vi.spyOn(tokens, "save").mockRejectedValueOnce(new Error("store is locked"));
  const lockedTicket = submissions.begin();
  await expect(
    submissions.complete(
      lockedTicket.id,
      sealBytes(lockedTicket, new TextEncoder().encode(newToken)),
      persist,
    ),
  ).rejects.toThrow("Could not save the machine access token");
  expect(token.value).toBe(fakeMachineToken);
  expect(approvals.list("chat-a").approvals).toHaveLength(1);
  expect(save).toHaveBeenCalledTimes(1);
  await expect(
    submissions.complete(ticket.id, envelope, (value) =>
      actions.saveToken(value, () => approvals.clear()),
    ),
  ).resolves.toEqual({
    accessible: 1,
    secrets: [{ secretId, name: "Service health", actions: ["health"] }],
  });
  expect(token.value).toBe(newToken);
  expect(await actions.eligible(choice)).not.toBe(target);
  expect(approvals.list("chat-a")).toEqual({ request: null, approvals: [] });
  const replay = await submissions
    .complete(ticket.id, envelope, async () => ({}))
    .catch((error: Error) => error.message);
  expect(replay).toBe(
    "Could not save the machine access token. Check the token, bws configuration, and host credential store.",
  );
  submissions.close();
});

test("a Basic-auth POST sends a fixed JSON body and releases only HTTP status, once per approval", async () => {
  const { directory, cli, tokens } = await fixture(undefined, "https://vault.bitwarden.com", true);
  const url = "https://service.example/jobs";
  const body = { job: "check" };
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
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
  const actions = new BitwardenActions(directory, tokens, request);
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
  const { actions, directory, cli } = await fixture();
  const file = path.join(directory, "actions.json");
  await writeFile(file, JSON.stringify({ cli, actions: {} }));
  await expect(actions.catalog()).resolves.toEqual({
    connected: true,
    accessible: 1,
    configured: 0,
    secrets: [{ secretId, name: "Service health", actions: [] }],
    entries: [],
  });
  await writeFile(
    file,
    JSON.stringify({ cli, actions: { health: { secretId: usernameId, url: endpoint } } }),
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
  const { actions, directory, cli, token } = await fixture(undefined, undefined, true);
  await writeFile(path.join(directory, "actions.json"), JSON.stringify({ cli, actions: {} }));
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
  token.value = "";
  await expect(actions.secrets()).resolves.toEqual({ secrets: null });
});

test("a Worker binding uses two explicit Secrets Manager records and consumes its approval", async () => {
  const { directory, cli, actions, approvals, request } = await fixture(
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
  const { directory, cli, actions, approvals, request } = await fixture();
  const searchChoice = { secretId, action: "firecrawl-search" };
  const query = "open source home health agency software";
  const url = "https://api.firecrawl.dev/v2/search";
  const configFile = path.join(directory, "actions.json");
  const auth = { type: "firecrawl-search", query };
  const configure = (action: Record<string, unknown>) =>
    writeFile(configFile, JSON.stringify({ cli, actions: { [searchChoice.action]: action } }));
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
  const { actions, approvals, request, directory, cli } = await fixture();
  await writeFile(
    path.join(directory, "actions.json"),
    JSON.stringify({
      cli,
      actions: {
        health: { secretId, url: endpoint },
        unsupported: { secretId, url: endpoint, auth: { type: "unsupported" } },
        malformed: { secretId, url: "http://service.example/health" },
      },
    }),
    { mode: 0o600 },
  );
  await expect(actions.saveToken(newToken, () => approvals.clear())).resolves.toMatchObject({
    accessible: 1,
  });
  const result = await actions.catalog();
  expect(result).toMatchObject({ connected: true, configured: 1, invalidActions: 2 });
  expect(result.entries.map(({ action }) => action)).toEqual(["health"]);
  await expect(approvals.request("chat-a", "unsupported", signal)).rejects.toThrow();
  await expect(actions.eligible({ secretId, action: "malformed" })).rejects.toThrow();
  approvals.add("chat-a", choice, await actions.eligible(choice));
  await expect(approvals.run("chat-a", choice, signal)).resolves.toEqual({ status: 200 });
  expect(request).toHaveBeenCalledTimes(1);
});

test("connection status verifies the saved token without returning metadata", async () => {
  const { actions, token } = await fixture();
  await expect(actions.connectionStatus()).resolves.toEqual({ connected: true });
  token.value = "";
  await expect(actions.connectionStatus()).resolves.toEqual({ connected: false });
  token.value = "invalid-fixture-token";
  await expect(actions.connectionStatus()).rejects.toThrow("Bitwarden operation unavailable");
});

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

test("revoke all clears only this chat’s grants and visible pending request", async () => {
  const { actions, approvals, request, token } = await fixture();
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  await approvals.run("chat-a", choice, signal); // Keep a completed receipt in A.
  approvals.add("chat-a", { ...choice, action: "other" }, target);
  approvals.add("chat-b", choice, target);
  const a = approvals.request("chat-a", "health", signal);
  const b = approvals.request("chat-b", "health", signal);
  await vi.waitFor(() => expect(approvals.pendingAgents().agentIds).toHaveLength(2));
  const old = approvals.list("chat-a").request!;
  const otherChat = approvals.list("chat-b");
  const push = vi.fn(() => approvals.pendingAgents());
  const stop = approvals.subscribe(push);

  approvals.revokeAgent("chat-a");
  approvals.revokeAgent("chat-a"); // Idempotent.
  await expect(a).resolves.toEqual({ action: "health", status: "cancelled" });
  expect(push).toHaveReturnedWith({ agentIds: ["chat-b"] });
  expect(approvals.list("chat-a")).toEqual({ request: null, approvals: [] });
  expect(approvals.list("chat-b")).toEqual(otherChat);
  expect(() => approvals.approveRequest("chat-a", old.id, choice, old.revision)).toThrow();
  expect(token.value).toBe(fakeMachineToken);
  expect(request).toHaveBeenCalledTimes(1);

  const { id, revision } = otherChat.request!;
  approvals.approveRequest("chat-b", id, choice, revision);
  await expect(b).resolves.toEqual({ action: "health", status: 200 });
  expect(request).toHaveBeenCalledTimes(2);
  stop();
});

test.each(["chat-only", "global"])(
  "%s revocation fences registrations already validating, without blocking future requests",
  async (scope) => {
    const { actions, approvals, request } = await fixture();
    const target = await actions.requestTarget("health", signal);
    const validating = gate();
    // Simulate validation that finishes even if its cancellation signal fires.
    const validation = vi.spyOn(actions, "requestTarget").mockImplementation(async () => {
      await validating.wait;
      return target;
    });
    const a = approvals.request("chat-a", "health", signal);
    const b = approvals.request("chat-b", "health", signal);
    if (scope === "chat-only") approvals.revokeAgent("chat-a");
    else approvals.clear();
    expect(validation.mock.calls[0][2].aborted).toBe(true);
    expect(validation.mock.calls[1][2].aborted).toBe(scope === "global");
    validating.open();
    await expect(a).resolves.toEqual({ action: "health", status: "cancelled" });
    if (scope === "global") {
      await expect(b).resolves.toEqual({ action: "health", status: "cancelled" });
      expect(approvals.pendingAgents().agentIds).toEqual([]);
    } else {
      await vi.waitFor(() => expect(approvals.pendingAgents().agentIds).toEqual(["chat-b"]));
      approvals.deny("chat-b", approvals.list("chat-b").request!.id);
      await expect(b).resolves.toEqual({ action: "health", status: "denied" });
    }
    const next = approvals.request("chat-a", "health", signal);
    await vi.waitFor(() => expect(approvals.pendingAgents().agentIds).toEqual(["chat-a"]));
    approvals.deny("chat-a", approvals.list("chat-a").request!.id);
    await expect(next).resolves.toEqual({ action: "health", status: "denied" });
    expect(request).not.toHaveBeenCalled();
  },
);

test("revoke all fences approval clicks awaiting the agent refresh, only in the selected chat", async () => {
  const { actions, approvals, request } = await fixture();
  const target = await actions.eligible(choice);
  const refreshing = gate();
  const isActive = vi.fn(async () => {
    await refreshing.wait;
    return true;
  });
  const a = approvals.approve("chat-a", choice, target, undefined, isActive);
  const b = approvals.approve("chat-b", choice, target, undefined, isActive);
  const revoked = expect(a).rejects.toThrow("Bitwarden operation unavailable");
  await vi.waitFor(() => expect(isActive).toHaveBeenCalledTimes(2));
  approvals.revokeAgent("chat-a");
  refreshing.open();
  await revoked;
  await expect(b).resolves.toMatchObject({ expiresAt: expect.any(Number) });
  expect(approvals.list("chat-a").approvals).toEqual([]);
  expect(approvals.list("chat-b").approvals).toHaveLength(1);
  await expect(
    approvals.approve("chat-a", choice, target, undefined, isActive),
  ).resolves.toMatchObject({
    expiresAt: expect.any(Number),
  });
  expect(request).not.toHaveBeenCalled();
});

test("revoke all prevents a run still preparing from sending the HTTPS action", async () => {
  const { actions, approvals, request, tokens, token } = await fixture();
  approvals.add("chat-a", choice, await actions.eligible(choice));
  const reading = gate();
  const read = vi.spyOn(tokens, "read").mockImplementation(async () => {
    await reading.wait;
    return token.value;
  });
  const running = approvals.run("chat-a", choice, signal);
  const cancelled = expect(running).rejects.toThrow("Bitwarden operation unavailable");
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  approvals.revokeAgent("chat-a");
  reading.open();
  await cancelled;
  expect(request).not.toHaveBeenCalled();
  expect(approvals.list("chat-a").approvals).toEqual([]);
});

test("revoke all aborts locally after dispatch without assuming remote effects were undone", async () => {
  const { actions, approvals, request } = await fixture();
  const target = await actions.eligible(choice);
  approvals.add("chat-a", choice, target);
  approvals.add("chat-b", choice, target);
  const sent = gate();
  const respond = gate();
  const remoteEffect = vi.fn();
  let dispatchedSignal: AbortSignal | null | undefined;
  request.mockImplementationOnce(async (_, init) => {
    dispatchedSignal = init?.signal;
    sent.open();
    await respond.wait;
    remoteEffect(); // The other side can still act after the caller aborts.
    return new Response(null, { status: 200 });
  });
  const running = approvals.run("chat-a", choice, signal);
  const cancelled = expect(running).rejects.toThrow("Bitwarden operation unavailable");
  await sent.wait;
  expect(dispatchedSignal?.aborted).toBe(false);
  approvals.revokeAgent("chat-a");
  expect(dispatchedSignal?.aborted).toBe(true);
  respond.open();
  await cancelled;
  expect(remoteEffect).toHaveBeenCalledOnce();
  expect(approvals.list("chat-a").approvals).toEqual([]);
  await expect(approvals.run("chat-a", choice, signal)).rejects.toThrow("No usable approval");
  await expect(approvals.run("chat-b", choice, signal)).resolves.toEqual({ status: 200 });
  expect(request).toHaveBeenCalledTimes(2);
});

test("revoke all stops an approved waiting request before its reserved grant can dispatch", async () => {
  const { approvals, request } = await fixture();
  const pending = approvals.request("chat-a", choice.action, signal);
  const cancelled = expect(pending).rejects.toThrow("Bitwarden operation unavailable");
  await vi.waitFor(() => expect(approvals.pendingAgents().agentIds).toEqual(["chat-a"]));
  const { id, revision } = approvals.list("chat-a").request!;
  approvals.approveRequest("chat-a", id, choice, revision);
  approvals.revokeAgent("chat-a"); // Revoke before the waiting tool resumes.
  await cancelled;
  expect(request).not.toHaveBeenCalled();
  expect(approvals.list("chat-a")).toEqual({ request: null, approvals: [] });
});
