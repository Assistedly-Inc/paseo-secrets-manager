import { expect, test, vi } from "vitest";
import { ClientSessions } from "../server/client-sessions.js";

test("only the last disconnect ends the approval session", () => {
  const first = new AbortController();
  const second = new AbortController();
  const onEnd = vi.fn();
  const clients = new ClientSessions(onEnd);
  clients.watch(first.signal);
  clients.watch(second.signal);
  const session = clients.signal;
  first.abort();
  expect(onEnd).not.toHaveBeenCalled();
  expect(session?.aborted).toBe(false);
  second.abort();
  expect(onEnd).toHaveBeenCalledTimes(1);
  expect(session?.aborted).toBe(true);
  expect(clients.signal).toBeUndefined();
  clients.watch(new AbortController().signal);
  expect(clients.signal?.aborted).toBe(false);
  expect(clients.signal).not.toBe(session);
});
