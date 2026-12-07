import type { z } from "zod";
import type { connectBitwarden } from "../shared/contracts.js";

export const connectionSetupRequired =
  "Connect with the secure prompt on the Mac running Paseo. Linux hosts need a configured credential runner.";

export const connectionPrompt =
  "Finish setup in the secure prompt on the Mac running Paseo. Never paste a token into chat.";

export const connectionCheckFailed =
  "Could not connect to Bitwarden. Check the Bitwarden CLI and Keychain access on the Mac running Paseo, or check the configured host runner.";

export async function connectOnHost(
  connect: (
    input: z.input<typeof connectBitwarden.input>,
  ) => Promise<z.output<typeof connectBitwarden.output>>,
  showPrompt: () => void,
) {
  let { status } = await connect({});
  if (status !== "setup_open") return status;
  showPrompt();
  const deadline = Date.now() + 210_000;
  while (status === "setup_open" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    ({ status } = await connect({ poll: true }));
  }
  return status === "setup_open" ? "unavailable" : status;
}
