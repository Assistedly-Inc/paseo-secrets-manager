import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { macKeychainPath } from "./mac-keychain.js";
import { macSetupSource } from "./mac-setup-source.js";

export type SetupResult = "saved" | "cancelled" | "unavailable";

export async function openMacSetup(
  cli: string,
  configFile: string,
  directory: string,
  signal: AbortSignal,
): Promise<SetupResult> {
  // No native dialog on a headless host or at another user's login window.
  if ((await stat("/dev/console")).uid !== process.getuid?.() || signal.aborted)
    return "unavailable";
  return new Promise((resolve) => {
    const child = spawn("/usr/bin/swift", ["-", cli, configFile, macKeychainPath(), directory], {
      cwd: directory,
      env: { HOME: directory, PATH: "/usr/bin:/bin" },
      stdio: ["pipe", "ignore", "ignore"],
      signal,
      killSignal: "SIGKILL",
    });
    child.on("error", () => undefined);
    child.stdin?.on("error", () => undefined);
    child.once("close", (code) => {
      if (code === 0) resolve("saved");
      else resolve(code === 2 ? "cancelled" : "unavailable");
    });
    child.stdin?.end(macSetupSource);
  });
}
