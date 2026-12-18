import { expect, test, vi } from "vitest";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server.js";
import { browseSpreadsheets } from "../shared/contracts.js";
import { listSpreadsheets } from "../server/spreadsheets.js";

vi.mock("../server/spreadsheets.js", { spy: true });

test("only an approved client subscription lists a page and returns it to the picker", async () => {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const stop = contribute({
    handle: ({ name }: { name: string }, handler: (...args: never[]) => unknown) =>
      handlers.set(name, handler),
    addHook: vi.fn(),
  } as unknown as PluginServerContext);
  try {
    const page = { files: [{ id: "fixture_1", name: "Example sheet" }], nextPageToken: "next" };
    const query = vi.mocked(listSpreadsheets).mockResolvedValue(page);
    expect(browseSpreadsheets.input.safeParse({ agentId: "chat" }).success).toBe(false);
    expect(
      browseSpreadsheets.input.safeParse({
        agentId: "chat",
        approved: true,
        url: "https://example.org",
      }).success,
    ).toBe(false);
    expect(query).not.toHaveBeenCalled();
    const handle = handlers.get(browseSpreadsheets.name) as (
      input: unknown,
      context: unknown,
    ) => Promise<void>;
    const push = vi.fn();
    const controller = new AbortController();
    const agent = { cwd: "/fixture", refresh: vi.fn() };
    const context = { push, signal: controller.signal, paseo: { agents: { ref: () => agent } } };
    await handle(browseSpreadsheets.input.parse({ agentId: "chat", approved: true }), context);
    expect(query).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledExactlyOnceWith({ status: "ready", page });
    await handle(
      browseSpreadsheets.input.parse({ agentId: "chat", approved: true, pageToken: "next" }),
      context,
    );
    expect(query).toHaveBeenLastCalledWith(expect.any(String), expect.anything(), "next");
    controller.abort();
    await handle(browseSpreadsheets.input.parse({ agentId: "chat", approved: true }), context);
    expect(query).toHaveBeenCalledTimes(2);
  } finally {
    await stop();
  }
});
