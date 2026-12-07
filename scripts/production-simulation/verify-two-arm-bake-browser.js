// Coupled two-arm MBCO-4ME bake cell browser journey (Plan 24):
// verifies the overlapped pipelined swap completes with zero collisions,
// and that the interlock-off negative control detects the collision and blocks.
async function verifyTwoArmBakeBrowser(page) {
  await page.route("**/src/dev/workflow-preview.tsx", previewStyles);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.evaluate(mountWorkflowSimulator, { kind: "standalone" });

  await openTwoArmForm(page);
  const author = page.getByRole("form", {
    name: "Two-arm oven cell (MBCO-4ME)",
    exact: true,
  });
  await chooseOption(
    page,
    author.getByRole("radiogroup", { name: "Interlock mode" }),
    { value: "overlapped" },
  );
  await author.screenshot({ path: "two-arm-author.png" });
  await author
    .getByRole("button", { name: "Prepare two-arm cell", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 240000 });
  const overlappedStation = page.locator('[data-two-arm-mode="overlapped"]');
  await overlappedStation.waitFor({ state: "attached", timeout: 15000 });
  const overlappedStatus = await page
    .locator('.pour-over-status[role="status"]')
    .textContent();
  if (!overlappedStatus?.includes("Swap complete"))
    throw new Error(
      `Expected overlapped two-arm swap to complete cleanly: ${overlappedStatus}`,
    );
  await page.screenshot({ path: "two-arm-overlapped-completed.png" });

  await page
    .getByRole("button", { name: "Back to recipes", exact: true })
    .click();
  await openTwoArmForm(page);
  await chooseOption(
    page,
    author.getByRole("radiogroup", { name: "Interlock mode" }),
    { value: "conflict" },
  );
  await author
    .getByRole("button", { name: "Prepare two-arm cell", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "blocked" })
    .waitFor({ timeout: 240000 });
  const conflictStation = page.locator('[data-two-arm-mode="conflict"]');
  await conflictStation.waitFor({ state: "attached", timeout: 15000 });
  const conflictStatus = await page
    .locator('.pour-over-status[role="status"]')
    .textContent();
  if (!conflictStatus?.includes("collision"))
    throw new Error(
      `Expected conflict mode to report inter-arm collision: ${conflictStatus}`,
    );
  await page.screenshot({ path: "two-arm-conflict-blocked.png" });

  return {
    result: "passed",
    overlappedStatus,
    conflictStatus,
  };
}

async function openTwoArmForm(page) {
  const form = page.getByRole("form", {
    name: "Two-arm oven cell (MBCO-4ME)",
    exact: true,
  });
  if (await form.isVisible()) return;
  await openWorkflowCard(page, /^Two-arm oven cell/);
  await form.waitFor({ state: "visible", timeout: 15000 });
}
