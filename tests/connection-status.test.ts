import { expect, test, vi } from "vitest";
import {
  readConnectionStatus,
  refreshConnectionStatus,
  setConnectionStatus,
  subscribeConnectionStatus,
} from "../client/connection-status.js";

test("status checks are shared per host and successful sign-in updates immediately", async () => {
  let complete!: (connected: boolean) => void;
  const check = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        complete = resolve;
      }),
  );
  const listener = vi.fn();
  const unsubscribe = subscribeConnectionStatus("host-a", listener);
  const first = refreshConnectionStatus("host-a", check);
  expect(refreshConnectionStatus("host-a", check)).toBe(first);
  await Promise.resolve();
  expect(check).toHaveBeenCalledTimes(1);
  setConnectionStatus("host-a", true);
  expect(listener).toHaveBeenCalledTimes(1);
  complete(false);
  await first;
  expect(readConnectionStatus("host-a")).toBe(true);
  expect(readConnectionStatus("host-b")).toBeUndefined();
  unsubscribe();
});

test("an unsuccessful check marks the host disconnected", async () => {
  await refreshConnectionStatus("unreachable", () => Promise.reject(new Error("unavailable")));
  expect(readConnectionStatus("unreachable")).toBe(false);
});
