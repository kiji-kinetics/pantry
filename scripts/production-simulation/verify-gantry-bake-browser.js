// Ceiling gantry bake browser journey (Plan 24):
// runs the full 500 Hz MuJoCo 4.0.0 WebAssembly bake cycle on Option A1 to
// verify both settled receipts (Oven Rail #2 and Cooling Rack Slot #7), then
// verifies the closed-door safety interlock on Option A2.
async function verifyGantryBakeBrowser(page) {
  await page.route("**/src/dev/workflow-preview.tsx", previewStyles);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.evaluate(mountWorkflowSimulator, { kind: "standalone" });

  await openGantryForm(page);
  const author = page.getByRole("form", {
    name: "Ceiling gantry bake",
    exact: true,
  });
  await chooseGantrySetup(page, author, {
    mount: "option-a1",
    mode: "full-bake-cycle",
    fault: "none",
  });
  await author.screenshot({ path: "gantry-author.png" });
  await author
    .getByRole("button", { name: "Prepare ceiling gantry", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 240000 });
  const ovenReceipt = await page
    .locator('[data-gantry-receipt="oven"]')
    .textContent();
  const rackReceipt = await page
    .locator('[data-gantry-receipt="rack"]')
    .textContent();
  if (!ovenReceipt?.includes("PASS") || !rackReceipt?.includes("PASS"))
    throw new Error(
      `Expected both settled receipts to pass: ${JSON.stringify({ ovenReceipt, rackReceipt })}`,
    );
  const fullBake = await readGantryValues(page);
  await page.screenshot({ path: "gantry-full-bake-completed.png" });

  await page
    .getByRole("button", { name: "Back to recipes", exact: true })
    .click();
  await openGantryForm(page);
  await chooseGantrySetup(page, author, {
    mount: "option-a2",
    mode: "load-oven",
    fault: "closed-door",
  });
  await author
    .getByRole("button", { name: "Prepare ceiling gantry", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  await page
    .locator('[data-gantry-failure="oven-door-closed"]')
    .waitFor({ timeout: 120000 });
  const faultStatus = await page
    .getByLabel("Execution status", { exact: true })
    .textContent();
  if (!faultStatus?.includes("blocked"))
    throw new Error(`Expected closed-door fault to block run: ${faultStatus}`);
  const fault = await readGantryValues(page);
  if (fault.mount !== "option-a2")
    throw new Error(`Expected Option A2 mount during fault: ${fault.mount}`);
  await page.screenshot({ path: "gantry-closed-door-fault.png" });

  return {
    result: "passed",
    fullBake: { ...fullBake, ovenReceipt, rackReceipt },
    fault: { ...fault, status: faultStatus },
  };
}

async function openGantryForm(page) {
  const form = page.getByRole("form", {
    name: "Ceiling gantry bake",
    exact: true,
  });
  if (await form.isVisible()) return;
  await openWorkflowCard(page, /^Ceiling gantry bake/);
  await form.waitFor({ state: "visible", timeout: 15000 });
}

async function chooseGantrySetup(page, author, setup) {
  const pick = async (label, value) => {
    const group = author.getByRole("radiogroup", { name: label });
    const control =
      (await group.count()) > 0 ? group : author.getByLabel(label);
    await chooseOption(page, control, { value });
  };
  await pick("Ceiling mount", setup.mount);
  await pick("Operation", setup.mode);
  await pick("Process check", setup.fault);
}

async function readGantryValues(page) {
  const station = page.locator("[data-gantry-mount]").first();
  await station.waitFor();
  return {
    mount: await station.getAttribute("data-gantry-mount"),
    phase: await station.getAttribute("data-gantry-phase"),
    step: Number(await station.getAttribute("data-gantry-step")),
    stage: await page.locator("[data-gantry-stage]").textContent(),
  };
}

verifyGantryBakeBrowser;
