import { expect, test, vi } from "vitest";
import { ClientSessions, SessionToken } from "../server/session-token.js";
import { TokenSubmissions } from "../server/token-submissions.js";
import { sealBytes } from "../shared/sealing.js";

const fixtureToken = "fake-machine-token";

test("the last client disconnect clears the token, and reconnect starts signed out", async () => {
  const tokens = new SessionToken();
  const first = new AbortController();
  const second = new AbortController();
  const onEnd = vi.fn(() => tokens.clear());
  const clients = new ClientSessions(onEnd);
  clients.watch(first.signal);
  clients.watch(second.signal);
  const session = clients.signal!;
  await expect(tokens.read(session)).resolves.toBeNull();
  await tokens.save(fixtureToken, session);
  first.abort();
  expect(onEnd).not.toHaveBeenCalled();
  await expect(tokens.read(session)).resolves.toBe(fixtureToken);
  second.abort();
  expect(onEnd).toHaveBeenCalledTimes(1);
  expect(session.aborted).toBe(true);
  expect(clients.signal).toBeUndefined();
  clients.watch(new AbortController().signal);
  const next = clients.signal!;
  expect(next).not.toBe(session);
  await expect(tokens.save(fixtureToken, session)).rejects.toThrow("session ended");
  await expect(tokens.read(next)).resolves.toBeNull();
  await tokens.save(fixtureToken, next);
  await expect(tokens.read(new AbortController().signal)).resolves.toBe(fixtureToken);
  await expect(new SessionToken().read(next)).resolves.toBeNull();
});

test("disconnect invalidates unfinished token submissions without disabling sign-in", async () => {
  const submissions = new TokenSubmissions();
  const client = new AbortController();
  const sessions = new ClientSessions(() => submissions.clear());
  sessions.watch(client.signal);
  const old = submissions.begin();
  const sealed = sealBytes(old, new TextEncoder().encode(fixtureToken));
  client.abort();
  const consume = vi.fn(async () => true);
  await expect(submissions.complete(old.id, sealed, consume)).rejects.toThrow();
  expect(consume).not.toHaveBeenCalled();
  sessions.watch(new AbortController().signal);
  const fresh = submissions.begin();
  await expect(
    submissions.complete(
      fresh.id,
      sealBytes(fresh, new TextEncoder().encode(fixtureToken)),
      consume,
    ),
  ).resolves.toBe(true);
  submissions.close();
});

test("signing out rotates the session while the same Paseo client stays connected", async () => {
  const tokens = new SessionToken();
  const client = new AbortController();
  const sessions = new ClientSessions(() => tokens.clear());
  sessions.watch(client.signal);
  const previous = sessions.signal!;
  await tokens.save(fixtureToken, previous);
  sessions.reset();
  expect(client.signal.aborted).toBe(false);
  expect(previous.aborted).toBe(true);
  const next = sessions.signal!;
  await expect(tokens.read(next)).resolves.toBeNull();
  await expect(tokens.save(fixtureToken, previous)).rejects.toThrow("session ended");
  await tokens.save(fixtureToken, next);
  await expect(tokens.read(next)).resolves.toBe(fixtureToken);
  client.abort();
  expect(next.aborted).toBe(true);
});
