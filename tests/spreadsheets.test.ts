import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { rootCertificates } from "node:tls";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { SpreadsheetApprovals } from "../server/spreadsheet-approvals.js";
import { driveListUrl, listSpreadsheets, loadSpreadsheetGateway } from "../server/spreadsheets.js";

import { listSpreadsheetsInput } from "../shared/spreadsheets.js";

const signal = new AbortController().signal;

test("Drive listing is limited to spreadsheet metadata, including shared-drive files", () => {
  const url = driveListUrl("foo&fields=*");
  expect(url.origin + url.pathname).toBe("https://www.googleapis.com/drive/v3/files");
  expect(url.searchParams.get("q")).toBe(
    "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
  );
  expect(url.searchParams.getAll("fields")).toEqual([
    "nextPageToken,incompleteSearch,files(id,name)",
  ]);
  expect(url.searchParams.get("includeItemsFromAllDrives")).toBe("true");
  expect(url.searchParams.get("pageToken")).toBe("foo&fields=*");
  expect(listSpreadsheetsInput.safeParse({ endpoint: "https://example.org" }).success).toBe(false);
});

test("requests only the configured OneCLI agent and refuses plaintext remote proxies", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "spreadsheet-test-"));
  try {
    await mkdir(path.join(root, "onecli"));
    const file = path.join(root, "onecli", "configuration.json");
    const base = {
      url: "https://onecli.example",
      apiKey: "fixture",
      workspaceId: "workspace",
      projectId: "project",
    };
    await writeFile(file, JSON.stringify(base), { mode: 0o600 });
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        env: { HTTPS_PROXY: "http://user:fixture@remote.example:1234" },
        caCertificate: "unused",
      }),
    );
    const directory = path.join(root, "bitwarden");
    await expect(loadSpreadsheetGateway(directory, signal, fetcher)).rejects.toThrow("named agent");
    expect(fetcher).not.toHaveBeenCalled();
    await writeFile(file, JSON.stringify({ ...base, agent: "drive agent" }));
    await expect(loadSpreadsheetGateway(directory, signal, fetcher)).rejects.toThrow(
      "the remote agent gateway uses plain HTTP",
    );
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      new URL("https://onecli.example/v1/container-config?agent=drive+agent"),
      expect.objectContaining({
        redirect: "manual",
        headers: expect.objectContaining({
          "X-Workspace-Id": "workspace",
          "X-Project-Id": "project",
        }),
      }),
    );
    fetcher.mockResolvedValueOnce(
      Response.json({
        env: { HTTPS_PROXY: "https://user:fixture@proxy.example:1234" },
        caCertificate: rootCertificates[0],
      }),
    );
    await expect(loadSpreadsheetGateway(directory, signal, fetcher)).resolves.toEqual({
      proxy: "https://user:fixture@proxy.example:1234/",
      ca: expect.stringContaining("BEGIN CERTIFICATE"),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("returns only names, IDs and pagination, and does not expose denied response bodies", async () => {
  const load = vi.fn().mockResolvedValue({ proxy: "unused", ca: "unused" });
  const get = vi
    .fn()
    .mockResolvedValueOnce({
      status: 200,
      body: JSON.stringify({
        files: [{ id: "sample_1", name: "Budget", private: "ignore" }],
        nextPageToken: "next",
        incompleteSearch: true,
      }),
    })
    .mockResolvedValueOnce({ status: 403, body: "private error body" });
  await expect(listSpreadsheets("unused", signal, undefined, load, get)).resolves.toEqual({
    files: [{ id: "sample_1", name: "Budget" }],
    nextPageToken: "next",
    incompleteSearch: true,
  });
  await expect(listSpreadsheets("unused", signal, "next", load, get)).rejects.toThrow(
    "Google Drive grant",
  );
  expect(get.mock.calls[1][0].searchParams.get("pageToken")).toBe("next");
});

test("approval is single-use, chat-bound, and cancelled when the caller stops", async () => {
  const approvals = new SpreadsheetApprovals();
  const first = approvals.wait("chat-a", false, signal);
  const { id } = approvals.get("chat-a")!;
  expect(approvals.decide("chat-b", id, true)).toBe(false);
  expect(approvals.decide("chat-a", id, true)).toBe(true);
  expect(approvals.decide("chat-a", id, true)).toBe(false);
  await expect(first).resolves.toBe("approved");
  const controller = new AbortController();
  const second = approvals.wait("chat-a", true, controller.signal);
  expect(approvals.get("chat-a")?.nextPage).toBe(true);
  controller.abort();
  await expect(second).resolves.toBe("cancelled");
  expect(approvals.agents()).toEqual([]);
});

test("a cancelled listing does not contact either the gateway or Drive", async () => {
  const controller = new AbortController();
  controller.abort();
  const load = vi.fn();
  const get = vi.fn();
  await expect(
    listSpreadsheets("unused", controller.signal, undefined, load, get),
  ).rejects.toThrow();
  expect(load).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
});

test("denying a review does not leave a usable approval", async () => {
  const approvals = new SpreadsheetApprovals();
  const pending = approvals.wait("chat-a", false, signal);
  const { id } = approvals.get("chat-a")!;
  expect(approvals.decide("chat-a", id, false)).toBe(true);
  expect(approvals.decide("chat-a", id, true)).toBe(false);
  await expect(pending).resolves.toBe("denied");
});
