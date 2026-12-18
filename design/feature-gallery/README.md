# Rebuild the listing gallery

These images render the plugin's React picker in an isolated browser fixture. The chat frame and SDK responses are synthetic. External network requests are blocked during capture; no accounts, credentials, or APIs are needed.

From this directory, run `npm ci`, then `npx vite --host 127.0.0.1 --port 37942 --strictPort`. In another terminal, set `PLAYWRIGHT` to the path of an installed Playwright package (with Chromium installed), then run `node capture.cjs`. The PNGs are written to the plugin's `assets` directory.
