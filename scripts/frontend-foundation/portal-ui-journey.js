// Run with playwright-cli run-code against the Portal Vite server.
// The dedicated previews provide data. Real components produce every outcome.
async function verifyPortalInterface(page) {
  const origin = new URL(page.url()).origin;
  const evidence = "output/playwright/ui-inventory";
  const checks = [];

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${origin}/commerce-preview.html?page=checkout&scenario=retry`,
  );
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await retry.waitFor();
  await retry.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("region", { name: "How customers buy", exact: true })
    .waitFor();
  if (await retry.count())
    throw new Error("Checkout recovery retained the failed state.");
  await page
    .getByRole("button", {
      name: "Cafe pickup and delivery Revision 4 Draft",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Hide settings", exact: true })
    .waitFor();
  checks.push(
    "Checkout recovers by keyboard after a failed read, then opens its draft editor.",
  );
  await page.screenshot({ path: `${evidence}/checkout-after.png` });

  await page.goto(`${origin}/access-preview.html?scenario=populated`);
  const tokens = page.getByRole("spinbutton", { name: "Tokens", exact: true });
  await tokens.waitFor();
  const originalTokens = await tokens.inputValue();
  await tokens.fill("12345");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  if ((await tokens.inputValue()) !== originalTokens) {
    throw new Error("Budget reset did not restore the current token limit.");
  }
  await page.locator("#ai-budgets").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${evidence}/access-budget-after.png` });
  await page.setViewportSize({ width: 320, height: 800 });
  const share = page.getByRole("button", {
    name: "Share a system",
    exact: true,
  });
  await share.scrollIntoViewIfNeeded();
  const shareBounds = await share.boundingBox();
  if (
    shareBounds === null ||
    shareBounds.width < 100 ||
    shareBounds.height > 80
  ) {
    throw new Error("The narrow sharing action is compressed.");
  }
  await page.screenshot({ path: `${evidence}/access-narrow-after.png` });
  await tokens.scrollIntoViewIfNeeded();
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("The budget form exceeds the narrow viewport.");
  }
  checks.push(
    "Budget reset preserves current limits; the narrow form and sharing action remain usable.",
  );

  await page.goto(`${origin}/commerce-preview.html?page=orders`);
  const table = page.getByRole("region", {
    name: "Orders table",
    exact: true,
  });
  await table.waitFor();
  await table.focus();
  for (let index = 0; index < 12; index += 1)
    await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    "document.querySelector('.crm-scroll').scrollLeft > 0",
  );
  if (
    (await page.evaluate("document.querySelector('.crm-scroll').scrollLeft")) <=
    0
  ) {
    throw new Error("The narrow order table cannot scroll by keyboard.");
  }
  await page
    .getByRole("button", { name: /Lifecycle/ })
    .first()
    .waitFor();
  await page.screenshot({ path: `${evidence}/orders-narrow-after.png` });
  checks.push("The narrow order table reveals trailing columns by keyboard.");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/agents-preview.html`);
  const createAgent = page.getByRole("button", {
    name: "Create agent",
    exact: true,
  });
  await createAgent.waitFor();
  await page.screenshot({ path: `${evidence}/agents-after.png` });
  await createAgent.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.waitForFunction(
    "document.activeElement === document.querySelector('.agents-page-heading .agent-console-new')",
  );
  checks.push(
    "The agent dialog opens by keyboard, closes with Escape, and restores focus.",
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${origin}/brain-preview.html`);
  await page
    .getByRole("navigation", { name: "Knowledge views", exact: true })
    .waitFor();
  const counts = page.locator(".brain-count");
  const firstCount = await counts.nth(0).boundingBox();
  const secondCount = await counts.nth(1).boundingBox();
  if (
    firstCount === null ||
    secondCount === null ||
    Math.abs(firstCount.y - secondCount.y) > 1
  ) {
    throw new Error("Brain summaries do not share a row at narrow width.");
  }
  await page.screenshot({ path: `${evidence}/brain-narrow-after.png` });
  await page.getByRole("link", { name: "Knowledge", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Knowledge", exact: true }).waitFor();
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("Brain exceeds the narrow viewport.");
  }
  checks.push(
    "Brain uses two summary columns at 320 pixels and retains keyboard view navigation with reduced motion.",
  );

  // The preview answers every connector route and keeps its state in the tab.
  await page.setViewportSize({ width: 1440, height: 1000 });
  const connector = `${origin}/integrations-preview.html?customConnector=preview_connector&connectorState=review`;
  await page.goto(connector);
  await page.evaluate("sessionStorage.clear()");
  await page.goto(connector);
  const drawer = page.locator("dialog[open]");
  const key = drawer.getByLabel("API key", { exact: true });
  await key.fill("wrong");
  await drawer
    .getByRole("button", { name: "Approve and connect", exact: true })
    .click();
  await drawer.getByText("Test failed", { exact: true }).waitFor();
  await key.fill("preview-key");
  await drawer.getByRole("button", { name: "Try again", exact: true }).click();
  await drawer.getByText("Kyoto bakery", { exact: true }).waitFor();
  if (
    await drawer.getByRole("button", { name: "Approve", exact: true }).count()
  ) {
    throw new Error("The approved connector still asks for its approval.");
  }
  await drawer.screenshot({ path: `${evidence}/custom-connector-after.png` });
  checks.push(
    "One press approves a custom connector and tests its key; a key that fails is named in place, and one more press connects the account.",
  );

  // Today: the preview answers each read. A started bake is the one write,
  // and only an approval of that proposal changes its row.
  await page.goto(`${origin}/home-preview.html?scenario=late`);
  const bake = page.getByRole("region", { name: "Bake", exact: true });
  const brownButter = bake
    .getByRole("listitem")
    .filter({ hasText: "Brown butter financier" });
  await brownButter.getByText("48", { exact: true }).waitFor();
  await brownButter.getByRole("button", { name: "Start", exact: true }).focus();
  await page.keyboard.press("Enter");
  await brownButter.getByText("The bake runs.", { exact: true }).waitFor();
  if (
    await brownButter
      .getByRole("button", { name: "Start", exact: true })
      .count()
  ) {
    throw new Error("A started bake can start a second time.");
  }
  const oolong = bake
    .getByRole("listitem")
    .filter({ hasText: "Oolong financier" });
  if (
    (await oolong
      .getByRole("button", { name: "Start", exact: true })
      .count()) !== 1
  ) {
    throw new Error("A started bake changed the row of another product.");
  }
  await page
    .getByRole("region", { name: "Order", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Almond flour" })
    .getByText("5", { exact: true })
    .waitFor();
  const failedPayments = await page
    .getByRole("region", { name: "Problems", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "2 payments failed" })
    .getByRole("link", { name: "Open", exact: true })
    .getAttribute("href");
  if (failedPayments === null || !failedPayments.endsWith("/payments")) {
    throw new Error("The failed payments row does not open Payments.");
  }
  await page.screenshot({
    path: `${evidence}/today-after.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 800 });
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("Today exceeds the narrow viewport.");
  }
  await page.goto(`${origin}/home-preview.html`);
  await page.getByText("No problems.", { exact: true }).waitFor();
  await page.getByText("Nothing to order.", { exact: true }).waitFor();
  await page.getByText("No open orders.", { exact: true }).waitFor();
  if (await page.getByRole("button", { name: "Start", exact: true }).count()) {
    throw new Error("A day with enough stock offers a bake to start.");
  }
  checks.push(
    "Today starts one bake by keyboard and leaves the other rows; each problem row opens its page; a quiet day shows no work, and the page fits 320 pixels.",
  );

  return { status: "passed", checks, screenshots: evidence };
}
