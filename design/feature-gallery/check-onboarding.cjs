const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT);
const local = process.env.PREVIEW_URL || "http://127.0.0.1:37942";

async function checkPicker(page) {
  await page.goto(`${local}/?scene=onboarding`);
  const steps = [
    "1. Connect Bitwarden",
    "2. Choose Service",
    "3. Copy ID--Never a Secret!",
    "4. Send it Paseo",
    "5. No secrets...No sweat!",
  ];
  const play = page.getByRole("button", { name: "Play demo", exact: true });
  await play.waitFor();
  let previousY = -1;
  for (const text of steps) {
    const step = page.getByText(text, { exact: true });
    await step.waitFor();
    const { y } = await step.boundingBox();
    assert.ok(y > previousY, `Step out of order: ${text}`);
    previousY = y;
  }
  for (const control of [
    page.getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" }),
    page.getByRole("button", { name: "Sign in to Google apps" }),
    page.getByRole("button", { name: "Sign in to Microsoft apps" }),
    page.getByRole("button", { name: "More sign-in services" }),
  ]) {
    await control.waitFor();
    assert.ok((await control.boundingBox()).y > previousY);
  }
  assert.equal(await page.locator('img[src^="data:image/gif"]').count(), 0);
  await play.click();
  assert.equal(await page.getByRole("link", { name: "GitHub sandbox credential" }).count(), 0);
  await page.waitForFunction(() =>
    [...document.images].some(
      (img) => img.src.startsWith("data:image/gif") && img.complete && img.naturalWidth === 720,
    ),
  );
  assert.equal(await page.getByRole("button", { name: /Stop demo|Get Started/ }).count(), 0);
  if (process.env.GUIDE_SCREENSHOT) await page.screenshot({ path: process.env.GUIDE_SCREENSHOT });
  const search = page.getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" });
  await search.fill("GitHub");
  await page.getByRole("link", { name: "GitHub sandbox credential" }).waitFor();
  assert.equal(await page.getByText(steps[0], { exact: true }).count(), 0);
  await search.fill("");
  await page.getByRole("button", { name: "Add Firecrawl record ID to draft" }).click();
  await page
    .locator(".draft")
    .filter({ hasText: "00000000-0000-4000-8000-000000000001" })
    .waitFor();
  assert.equal(await page.evaluate(() => window.fixtureApprovals.length), 0);
}

async function checkRecordInsertion(page) {
  await page.goto(`${local}/?scene=onboarding`);
  const search = page.getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" });
  await search.fill("Firecrawl");
  await page.getByRole("link", { name: "Firecrawl API key", exact: true }).click();
  await page
    .getByText(
      "Find Paseo plugin documentation with Firecrawl 00000000-0000-4000-8000-000000000001",
      { exact: true },
    )
    .waitFor();
  assert.equal(
    await page.locator(".draft").textContent(),
    "Find Paseo plugin documentation with Firecrawl 00000000-0000-4000-8000-000000000001",
  );
  assert.equal(await page.locator(".messages .message").count(), 0);
  assert.equal(await page.evaluate(() => window.fixtureApprovals.length), 0);
}

async function checkSetup(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${local}/?scene=setup`);
  await page.getByRole("button", { name: "Play demo" }).waitFor();
  await page.waitForFunction(() =>
    [...document.images].some(
      (img) => img.src.startsWith("data:image/png") && img.complete && img.naturalWidth === 720,
    ),
  );
  assert.equal(
    await page.getByRole("button", { name: "Add Firecrawl record ID to draft" }).count(),
    0,
  );
  await page.getByRole("button", { name: "Open Firecrawl sign-in / API keys" }).click();
  assert.deepEqual(await page.evaluate(() => window.fixtureLinks), [
    "https://www.firecrawl.dev/app/api-keys",
  ]);
  await page.goto(`${local}/?scene=connect`);
  await page.getByRole("button", { name: "Connect Bitwarden", exact: true }).click();
  const token = page.getByPlaceholder("Paste access token");
  await token.fill("fixture-only-token");
  assert.equal(await token.getAttribute("type"), "password");
}

async function checkApproval(page) {
  await page.goto(`${local}/?scene=firecrawl-review`);
  const approve = page.getByRole("button", { name: "Approve once", exact: true });
  await approve.waitFor();
  assert.equal(await approve.isEnabled(), false);
  await page.getByRole("button", { name: "Review search query" }).click();
  await page.getByText("Search query: Paseo plugin documentation").waitFor();
  await approve.click();
  const calls = await page.evaluate(() => window.fixtureApprovals);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "firecrawl-search");
  assert.deepEqual(calls[0].inputs, { query: "Paseo plugin documentation" });
}

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.route("**/*", (route) =>
      route.request().url().startsWith(`${local}/`) ? route.continue() : route.abort(),
    );
    await checkPicker(page);
    await checkRecordInsertion(page);
    await checkSetup(page);
    await checkApproval(page);
    assert.deepEqual(errors, []);
    console.log("Onboarding browser checks passed (offline fixture).");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
