# Rebuild the listing gallery

These images render the plugin's React picker in an isolated browser fixture. The chat frame and SDK responses are synthetic. External network requests are blocked during capture; no accounts, credentials, or APIs are needed.

From this directory, run `npm ci`, then `npx vite --host 127.0.0.1 --port 37942 --strictPort`. In another terminal, set `PLAYWRIGHT` to the path of an installed Playwright package (with Chromium installed), then run `node capture.cjs`. The PNGs are written to the plugin's `assets` directory. Set `BROWSER_CHANNEL=chrome` for installed Chrome or `PREVIEW_URL` to use a different local fixture URL.

The public Paseo registry pins an exact commit. To refresh the published images, submit a Git update containing the generated files and their `paseo-plugin.json` media entries to [the Paseo registry](https://github.com/getpaseo/plugins#submit-a-plugin).

With the fixture server running, run `PLAYWRIGHT=/path/to/playwright node check-onboarding.cjs` to verify the walkthrough, search, masked input, draft-only action, and query review. Set `BROWSER_CHANNEL=chrome` to use installed Chrome instead of Playwright Chromium.
