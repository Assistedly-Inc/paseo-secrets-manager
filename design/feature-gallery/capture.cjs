const { chromium } = require(process.env.PLAYWRIGHT);
async function prepareFirecrawlScene(page, scene) {
  if (scene === "firecrawl-review") {
    await page.getByRole("button", { name: "Review search query" }).click();
    await page.getByText("Search query: Paseo plugin documentation", { exact: true }).waitFor();
    const approve = page.getByRole("button", { name: "Approve once", exact: true });
    await approve.waitFor();
    if (!(await approve.isEnabled())) throw Error("Query review did not unlock approval");
    const clip = await page.locator(".app").boundingBox(),
      button = await approve.boundingBox();
    if (button.y < clip.y || button.y + button.height > clip.y + clip.height)
      throw Error("Approval button is clipped");
  }
  if (scene === "firecrawl-result") {
    const chat = page.getByRole("img", { name: /Fictional Paseo chat/ });
    await chat.waitFor();
    await chat.evaluate((img) => img.decode());
    if (await page.locator(".panel").count())
      throw Error("Plugin panel must not be visible in the result");
  }
}

(async () => {
  const b = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL });
  const page = await b.newPage({
    viewport: { width: 1200, height: 675 },
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  await page.clock.setFixedTime(new Date("2026-01-01T14:00:00Z"));
  const local = "http://127.0.0.1:37942";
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
  const allScenes = [
    "firecrawl-review",
    "firecrawl-result",
    "review",
    "result",
    "apps",
    "app-connected",
    "connect",
    "search",
    "draft",
  ];
  const requested = process.argv.slice(2);
  for (const scene of requested.length ? requested : allScenes) {
    if (!allScenes.includes(scene)) throw Error(`Unknown gallery scene: ${scene}`);
    await page.goto(`${local}/?scene=${scene}`);
    await prepareFirecrawlScene(page, scene);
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
      const token = page.getByPlaceholder("Paste access token");
      await token.waitFor();
      if ((await token.getAttribute("type")) !== "password")
        throw Error("Token field is not masked");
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
      await page
        .locator(".draft")
        .filter({ hasText: "00000000-0000-4000-8000-000000000001" })
        .waitFor();
    }
    if (errors.length) throw errors[0];
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `../../assets/gallery-${scene}.png` });
    console.log(scene);
  }
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
