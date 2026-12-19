# Rebuild the listing gallery

These images render the plugin's React picker in an isolated browser fixture. The chat frame and SDK responses are synthetic. External network requests are blocked during capture; no accounts, credentials, or APIs are needed.

From this directory, run `npm ci`, then `npx vite --host 127.0.0.1 --port 37942 --strictPort`. In another terminal, set `PLAYWRIGHT` to the path of an installed Playwright package (with Chromium installed), then run `node capture.cjs`. To rebuild only the two lead images, run `node capture.cjs firecrawl-review firecrawl-result`. The first is the real picker with a sample query expanded; the second uses the walkthrough’s fictional Paseo desktop chat poster. Set `BROWSER_CHANNEL=chrome` to use installed Chrome. The PNGs are written to the plugin's `assets` directory.

With the fixture server running, run `PLAYWRIGHT=/path/to/playwright node check-onboarding.cjs` to verify the walkthrough, search, masked input, draft-only action, and query review. Set `BROWSER_CHANNEL=chrome` to use installed Chrome instead of Playwright Chromium.
