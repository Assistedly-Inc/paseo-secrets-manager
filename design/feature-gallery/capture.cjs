const { chromium } = require(process.env.PLAYWRIGHT);
(async () => {
  const b = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL });
  const page = await b.newPage({
    viewport: { width: 1200, height: 675 },
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  const errors = [];
  await page.clock.setFixedTime(new Date("2026-01-01T14:00:00Z"));
  const local = process.env.PREVIEW_URL || "http://127.0.0.1:37942";
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(local + "/")
      ? route.continue()
      : route.abort(),
  );
  page.on("pageerror", (e) => {
    errors.push(e);
    console.error(e);
  });
  for (const scene of ["review", "result", "apps", "app-connected", "connect", "search", "draft"]) {
    await page.goto(`${local}/?scene=${scene}`);
    if (scene === "review")
      await page.getByRole("button", { name: "Approve once", exact: true }).waitFor();
    if (scene === "result") await page.getByText("HTTP 200", { exact: true }).waitFor();
    if (scene === "apps" || scene === "app-connected") {
      await page.getByRole("button", { name: "Sign in to Google apps" }).click();
      const sheets = page.getByRole("button", { name: "Sign in to Google Sheets", exact: true });
      await sheets.waitFor();
      if (scene === "app-connected") {
        await sheets.click();
        await page
          .getByText("Google Sheets is connected. This does not grant this chat access.", {
            exact: true,
          })
          .waitFor();
      }
    }
    if (scene === "connect") {
      await page.getByRole("button", { name: "Connect Bitwarden", exact: true }).click();
      await page.getByLabel("2. Paste your access token", { exact: true }).waitFor();
    }
    if (scene === "search") {
      await page
        .getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" })
        .fill("GitHub");
      await page.getByRole("link", { name: "GitHub sandbox credential" }).waitFor();
      if (await page.getByRole("link", { name: "Analytics demo credential" }).count())
        throw Error("Search did not filter");
    }
    if (scene === "draft") {
      await page
        .getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" })
        .fill("GitHub");
      await page.getByRole("link", { name: "GitHub read-only credential", exact: true }).click();
      await page.getByText(/Bitwarden Secrets ID 00000000-0000-4000-8000-000000000001/).waitFor();
    }
    if (scene !== "connect" && scene !== "draft")
      await page.getByRole("heading", { name: "Passwords & Secrets Vault", exact: true }).waitFor();
    if (errors.length) throw errors[0];
    await page.screenshot({ path: `../../assets/gallery-${scene}.png` });
    console.log(scene);
  }
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
