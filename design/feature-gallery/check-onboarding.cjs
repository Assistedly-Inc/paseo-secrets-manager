const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT);
const local = process.env.PREVIEW_URL || "http://127.0.0.1:37942";

async function checkPicker(page) {
  await page.goto(`${local}/?scene=onboarding`);
  const title = page.getByRole("heading", {
    name: "Passwords & Secrets Vault",
    exact: true,
  });
  assert.equal(await title.evaluate((el) => getComputedStyle(el).fontSize), "22px");
  const firstStep = page.getByText("Step 1: Connect Bitwarden", { exact: true });
  const play = page.getByRole("button", { name: "Play walkthrough", exact: true });
  await firstStep.waitFor();
  assert.equal(await play.count(), 0);
  const secondStep = page.getByText("Step 2: Search for Secret", { exact: true });
  await secondStep.waitFor({ timeout: 4000 });
  assert.equal(await page.getByRole("button", { name: "Get Started", exact: true }).count(), 0);
  assert.equal(await firstStep.count(), 0);
  if (process.env.GUIDE_SCREENSHOT) await page.screenshot({ path: process.env.GUIDE_SCREENSHOT });
  await page.getByText("Step 3: Copy ID in chat", { exact: true }).waitFor({ timeout: 4000 });
  assert.equal(await secondStep.count(), 0);
  await page.getByText("Step 4: You're authenticated!", { exact: true }).waitFor({ timeout: 4000 });
  await play.waitFor({ timeout: 6500 });
  const frame = play.locator("../..").locator("img");
  const { x, y, width, height } = await frame.boundingBox();
  const control = await play.boundingBox();
  assert.ok(Math.abs(control.x + control.width / 2 - (x + width / 2)) < 2);
  assert.ok(Math.abs(control.y + control.height / 2 - (y + height / 2)) < 2);
  assert.equal(await page.getByRole("button", { name: "Play demo", exact: true }).count(), 0);
  assert.equal(await firstStep.count(), 0);
  await play.click();
  await play.waitFor({ state: "hidden" });
  await firstStep.waitFor();
  await secondStep.waitFor({ timeout: 4000 });
  const search = page.getByRole("textbox", { name: "Search Bitwarden secrets by name or ID" });
  await search.fill("GitHub");
  await page.getByRole("link", { name: "GitHub sandbox credential" }).waitFor();
  assert.equal(await secondStep.count(), 0);
  await search.fill("");
  await page.getByRole("button", { name: "Add Firecrawl record ID to draft" }).click();
  await page
    .locator(".draft")
    .filter({ hasText: "Bitwarden Secrets ID 00000000-0000-4000-8000-000000000001" })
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
      "Find Paseo plugin documentation with Firecrawl Bitwarden Secrets ID 00000000-0000-4000-8000-000000000001",
      { exact: true },
    )
    .waitFor();
  assert.equal(
    await page.locator(".draft").textContent(),
    "Find Paseo plugin documentation with Firecrawl Bitwarden Secrets ID 00000000-0000-4000-8000-000000000001",
  );
  assert.equal(await page.locator(".messages .message").count(), 0);
  assert.equal(await page.evaluate(() => window.fixtureApprovals.length), 0);
}

async function checkSetup(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${local}/?scene=setup`);
  assert.equal(await page.getByRole("button", { name: "Play walkthrough" }).count(), 0);
  await page.getByText("Step 1: Connect Bitwarden", { exact: true }).waitFor();
  await page.waitForFunction(() =>
    [...document.images].some(
      (img) => img.src.startsWith("data:image/png") && img.complete && img.naturalWidth === 720,
    ),
  );
  assert.equal(
    await page.getByRole("button", { name: "Add Firecrawl record ID to draft" }).count(),
    0,
  );
  // Stay on the first frame longer than its normal dwell.
  await page
    .getByText("Step 2: Search for Secret", { exact: true })
    .waitFor({ timeout: 3300, state: "visible" })
    .then(
      () => assert.fail("reduced-motion walkthrough advanced"),
      (error) => {
        if (error.name !== "TimeoutError") throw error;
      },
    );
  await page.getByRole("button", { name: "Open Firecrawl sign-in / API keys" }).click();
  assert.deepEqual(await page.evaluate(() => window.fixtureLinks), [
    "https://www.firecrawl.dev/app/api-keys",
  ]);
  await page.goto(`${local}/?scene=connect`);
  await page.getByRole("button", { name: "Connect Bitwarden", exact: true }).click();
  const machineAccounts = page.getByRole("link", {
    name: "1. Open Bitwarden Machine Accounts ↗",
    exact: true,
  });
  const token = page.getByLabel("2. Paste your access token", { exact: true });
  const submit = page.getByRole("button", { name: "Connect Bitwarden", exact: true });
  // Match a short host panel and verify that every required control is visible before
  // Playwright gets a chance to scroll it into view during click/fill.
  await page.addStyleTag({ content: ".panel { max-height: 240px; overflow: hidden; }" });
  for (const control of [
    machineAccounts,
    page.getByText("2. Paste your access token", { exact: true }),
    token,
    submit,
  ]) {
    await control.waitFor();
    const ratio = await control.evaluate(
      (element) =>
        new Promise((resolve) => {
          const observer = new IntersectionObserver(([entry]) => {
            observer.disconnect();
            resolve(entry.intersectionRatio);
          });
          observer.observe(element);
        }),
    );
    assert.ok(
      ratio >= 0.99,
      `${(await control.getAttribute("aria-label")) || (await control.textContent())} is clipped`,
    );
  }
  assert.equal(await page.getByRole("button", { name: "More sign-in services" }).count(), 0);
  assert.equal(await page.getByText("Step 1: Connect Bitwarden", { exact: true }).count(), 0);
  assert.equal(await submit.isEnabled(), false);
  await machineAccounts.click();
  assert.deepEqual(await page.evaluate(() => window.fixtureLinks), [
    "https://vault.bitwarden.com/#/sm",
  ]);
  await token.fill("fixture-only-token");
  assert.equal(await token.getAttribute("type"), "password");
  assert.equal(await submit.isEnabled(), true);
  await submit.click();
  await page.getByText("Could not connect. Check the token and the host’s bws setup.").waitFor();
  assert.equal(await token.inputValue(), "");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "More sign-in services" }).waitFor();
}

async function checkApproval(page) {
  const approve = page.getByRole("button", { name: "Approve once", exact: true });
  const deny = page.getByRole("button", { name: "Deny", exact: true });
  await page.goto(`${local}/?scene=firecrawl-review&missing-query`);
  await page.getByText("Ask the agent to propose a search query for approval.").waitFor();
  assert.equal(await approve.isEnabled(), false);
  assert.equal(await deny.isEnabled(), true);
  assert.equal(await page.evaluate(() => window.fixtureApprovals.length), 0);

  await page.goto(`${local}/?scene=firecrawl-review`);
  await approve.waitFor();
  const receipt = page.getByText("Firecrawl access approved", { exact: true });
  await page
    .getByText("Send this search to Firecrawl? It may use credits.", { exact: true })
    .waitFor();
  assert.equal(await receipt.count(), 0);
  assert.equal(
    await page.getByText("POST https://api.firecrawl.dev/v2/search", { exact: true }).count(),
    0,
  );
  assert.equal(await approve.isEnabled(), true);
  assert.equal(await deny.isEnabled(), true);
  await deny.hover();
  assert.equal(await deny.evaluate((el) => getComputedStyle(el).cursor), "pointer");
  await deny.click();
  await page.getByText("Denied. No request was sent.", { exact: true }).waitFor();
  assert.equal(await approve.count(), 0);
  assert.equal(await page.evaluate(() => window.fixtureApprovals.length), 0);
  assert.deepEqual(
    await page.evaluate(() => window.fixtureDenials.map(({ requestId }) => requestId)),
    ["00000000-0000-4000-8000-000000000005"],
  );
  await page.reload();
  await page.getByText("Paseo plugin documentation", { exact: true }).waitFor();
  const details = page.getByRole("button", { name: "Technical details" });
  const endpoint = page.getByText("POST https://api.firecrawl.dev/v2/search", { exact: true });
  await details.click();
  await endpoint.waitFor();
  await details.click();
  await endpoint.waitFor({ state: "hidden" });
  const approveBox = await approve.boundingBox();
  const denyBox = await deny.boundingBox();
  assert.ok(denyBox.x > approveBox.x);
  assert.ok(Math.abs(denyBox.y - approveBox.y) < 1);
  assert.ok(Math.abs(denyBox.width - approveBox.width) < 1);
  assert.equal(
    await approve.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(23, 100, 63)",
  );
  assert.equal(
    await deny.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(155, 44, 44)",
  );
  await approve.hover();
  assert.equal(await approve.evaluate((el) => getComputedStyle(el).cursor), "pointer");
  await approve.click();
  assert.equal(await page.evaluate(() => window.fixtureDenials.length), 0);
  const calls = await page.evaluate(() => window.fixtureApprovals);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "firecrawl-search");
  assert.deepEqual(calls[0].inputs, { query: "Paseo plugin documentation" });
  await receipt.waitFor();
  assert.equal(await approve.count(), 0);
  assert.equal(
    await page.getByText("Search by name or ID to find a secret.", { exact: true }).count(),
    0,
  );
  assert.equal(
    await page.getByRole("link", { name: "00000000-0000-4000-8000-000000000001" }).count(),
    0,
  );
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
    if (!process.argv.includes("--approval-only")) {
      await checkPicker(page);
      await checkRecordInsertion(page);
      await checkSetup(page);
    }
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
