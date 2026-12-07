// Loose-tin multi-body payload limits browser journey (Plan 42B M3):
// verifies nominal 1.0x financier carry completes within safe slip/tip limits,
// and that a 3.0x slick tall-mould stress carry flags LIMIT EXCEEDED.
async function verifyLooseTinBrowser(page) {
  await page.route("**/src/dev/workflow-preview.tsx", previewStyles);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.evaluate(mountWorkflowSimulator, { kind: "standalone" });

  await openLooseTinForm(page);
  const author = page.getByRole("form", {
    name: "Loose-tin payload limits (MBCO-4ME)",
    exact: true,
  });
  await author.screenshot({ path: "loose-tin-author.png" });
  await author
    .getByRole("button", { name: "Prepare loose-tin study", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 240000 });
  const safeStation = page.locator(
    '[data-loose-tin-robot="fairino-fr10"][data-loose-tin-regime="financier"]',
  );
  await safeStation.waitFor({ state: "attached", timeout: 15000 });
  const safeStatus = await page
    .locator('.pour-over-status[role="status"]')
    .textContent();
  if (!safeStatus?.includes("SAFE CARRY"))
    throw new Error(`Expected nominal carry to pass safely: ${safeStatus}`);
  await page.screenshot({ path: "loose-tin-safe-completed.png" });

  await page
    .getByRole("button", { name: "Back to recipes", exact: true })
    .click();
  await openLooseTinForm(page);
  await chooseLooseTinOption(page, author, "Tin geometry", "tall-mould");
  await chooseLooseTinOption(page, author, "Deck friction μ", "0.15");
  await chooseLooseTinOption(page, author, "Carry speed", "3");
  await author
    .getByRole("button", { name: "Prepare loose-tin study", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: /completed|blocked|failed/ })
    .waitFor({ timeout: 240000 });
  const stressStation = page.locator(
    '[data-loose-tin-robot="fairino-fr10"][data-loose-tin-regime="tall-mould"]',
  );
  await stressStation.waitFor({ state: "attached", timeout: 15000 });
  const stressStatus = await page
    .locator('.pour-over-status[role="status"]')
    .textContent();
  if (!stressStatus?.includes("LIMIT EXCEEDED"))
    throw new Error(
      `Expected 3.0x slick tall-mould stress carry to exceed limits: ${stressStatus}`,
    );
  await page.screenshot({ path: "loose-tin-stress-completed.png" });

  return {
    result: "passed",
    safeStatus,
    stressStatus,
  };
}

async function openLooseTinForm(page) {
  const form = page.getByRole("form", {
    name: "Loose-tin payload limits (MBCO-4ME)",
    exact: true,
  });
  if (await form.isVisible()) return;
  await openWorkflowCard(page, /^Loose-tin payload limits/);
  await form.waitFor({ state: "visible", timeout: 15000 });
}

async function chooseLooseTinOption(page, author, label, value) {
  const group = author.getByRole("radiogroup", { name: label });
  const control =
    (await group.count()) > 0
      ? group
      : author.getByRole("combobox", { name: label, exact: true });
  await chooseOption(page, control, { value });
}
