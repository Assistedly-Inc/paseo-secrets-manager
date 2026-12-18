import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listOneCliProviders, loginWithOneCli } from "../server/onecli.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "onecli-login-"));
  await mkdir(path.join(root, "onecli"));
  await writeFile(
    path.join(root, "onecli", "configuration.json"),
    JSON.stringify({ url: "https://onecli.example", apiKey: "fixture" }),
    { mode: 0o600 },
  );
});
afterEach(async () => rm(root, { recursive: true, force: true }));

test("reuses a connected Gmail account without opening a browser", async () => {
  const request = vi.fn().mockResolvedValue(Response.json([{ status: "connected" }]));
  const launch = vi.fn();
  expect(
    await loginWithOneCli(
      path.join(root, "bitwarden"),
      "gmail",
      new AbortController().signal,
      request,
      launch,
    ),
  ).toBe("already_connected");
  expect(request).toHaveBeenCalledOnce();
  expect(launch).not.toHaveBeenCalled();
});

test.each([
  ["https://github.com/login/oauth/authorize?state=fixture", true],
  ["https://github.com/unexpected", false],
  ["https://example.org/login/oauth/authorize", false],
])("opens only the expected provider consent URL: %s", async (url, allowed) => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.redirect(url));
  const launch = vi.fn();
  const result = loginWithOneCli(
    path.join(root, "bitwarden"),
    "github",
    new AbortController().signal,
    request,
    launch,
  );
  if (allowed) {
    await expect(result).resolves.toBe("consent_opened");
    expect(launch).toHaveBeenCalledWith(url, expect.anything());
  } else {
    await expect(result).rejects.toThrow("Unexpected consent destination");
    expect(launch).not.toHaveBeenCalled();
  }
  expect(request.mock.calls[1][1].redirect).toBe("manual");
});

test("a connected Google Drive entry checks Drive, not Gmail", async () => {
  const request = vi.fn().mockResolvedValue(Response.json([{ status: "connected" }]));
  const launch = vi.fn();
  await expect(
    loginWithOneCli(
      path.join(root, "bitwarden"),
      "google-drive",
      new AbortController().signal,
      request,
      launch,
    ),
  ).resolves.toBe("already_connected");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    new URL("https://onecli.example/v1/connections?provider=google-drive"),
    expect.objectContaining({ redirect: "manual" }),
  );
  expect(launch).not.toHaveBeenCalled();
});

test.each([
  ["https://accounts.google.com/o/oauth2/v2/auth?state=fixture", true],
  ["https://github.com/login/oauth/authorize", false],
])(
  "Google Sheets uses its own authorize endpoint and only opens Google consent: %s",
  async (url, allowed) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.redirect(url));
    const launch = vi.fn();
    const result = loginWithOneCli(
      path.join(root, "bitwarden"),
      "google-sheets",
      new AbortController().signal,
      request,
      launch,
    );
    if (allowed) {
      await expect(result).resolves.toBe("consent_opened");
      expect(launch).toHaveBeenCalledWith(url, expect.anything());
    } else {
      await expect(result).rejects.toThrow("Unexpected consent destination");
      expect(launch).not.toHaveBeenCalled();
    }
    expect(request).toHaveBeenNthCalledWith(
      2,
      new URL("https://onecli.example/v1/apps/google-sheets/authorize"),
      expect.objectContaining({ redirect: "manual" }),
    );
  },
);

test("lists only supported OAuth apps advertised by the host, without starting consent", async () => {
  const request = vi.fn().mockResolvedValue(
    Response.json([
      { id: "google-drive", connectionType: "oauth" },
      { id: "outlook-mail", connectionType: "oauth", name: "Ignored label" },
      { id: "notion", connectionType: "api_key" },
      { id: "unknown-app", connectionType: "oauth" },
      { id: "outlook-mail", connectionType: "oauth" },
    ]),
  );
  await expect(
    listOneCliProviders(path.join(root, "bitwarden"), new AbortController().signal, request),
  ).resolves.toEqual(["google-drive", "outlook-mail"]);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    new URL("https://onecli.example/v1/apps"),
    expect.objectContaining({ redirect: "manual" }),
  );
});

test.each([
  ["https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=fixture", true],
  ["https://accounts.google.com/o/oauth2/v2/auth", false],
])("Outlook Mail only opens the expected Microsoft consent endpoint: %s", async (url, allowed) => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.redirect(url));
  const launch = vi.fn();
  const result = loginWithOneCli(
    path.join(root, "bitwarden"),
    "outlook-mail",
    new AbortController().signal,
    request,
    launch,
  );
  if (allowed) {
    await expect(result).resolves.toBe("consent_opened");
    expect(launch).toHaveBeenCalledWith(url, expect.anything());
  } else {
    await expect(result).rejects.toThrow("Unexpected consent destination");
    expect(launch).not.toHaveBeenCalled();
  }
});

test.each([
  ["notion", "https://api.notion.com/v1/oauth/authorize?state=fixture", true],
  ["linear", "https://linear.app/oauth/authorize?state=fixture", true],
  ["dropbox", "https://www.dropbox.com/oauth2/authorize?state=fixture", true],
  ["notion", "https://api.notion.com/v1/oauth/authorize/other", false],
  ["linear", "https://linear.app.example.org/oauth/authorize", false],
  ["dropbox", "https://user@www.dropbox.com/oauth2/authorize", false],
] as const)("%s validates its own exact consent destination: %s", async (id, url, allowed) => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.redirect(url));
  const launch = vi.fn();
  const result = loginWithOneCli(
    path.join(root, "bitwarden"),
    id,
    new AbortController().signal,
    request,
    launch,
  );
  if (allowed) {
    await expect(result).resolves.toBe("consent_opened");
    expect(launch).toHaveBeenCalledExactlyOnceWith(url, expect.anything());
  } else {
    await expect(result).rejects.toThrow("Unexpected consent destination");
    expect(launch).not.toHaveBeenCalled();
  }
});
