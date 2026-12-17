// Ceiling gantry bake browser journey (Plan 24):
// runs the 1-tray bake cycle (Option A1), verifies the closed-door interlock
// (Option A2), and completes a full 4-tray, all-rail oven shift verifying all
// 8 settled receipts (Oven Rails #1–#4 and Cooling Rack Slots #5–#8).
async function verifyGantryBakeBrowser(page) {
  await page.route("**/src/dev/workflow-preview.tsx", previewStyles);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.evaluate(mountWorkflowSimulator, { kind: "standalone" });

  const author = page.getByRole("form", {
    name: "Ceiling gantry bake",
    exact: true,
  });
  // The production schedule must include the oven dwell and both transfers.
  await chooseGantrySetup(page, author, {
    mount: "option-a1",
    mode: "scheduled-bake",
    trayCount: "2",
  });
  await startGantry(page, author);
  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 180000 });
  const elapsed = Number(
    (
      await page.getByLabel("Simulation seconds", { exact: true }).innerText()
    ).replaceAll(",", ""),
  );
  const scheduledRack = await page
    .locator('[data-gantry-receipt="rack"]')
    .allTextContents();
  if (
    !(elapsed > 900 && elapsed < 1200) ||
    scheduledRack.length !== 2 ||
    !scheduledRack.every((r) => r.includes("PASS"))
  )
    throw new Error(JSON.stringify({ elapsed, scheduledRack }));
  await page.screenshot({ path: "gantry-scheduled-bake.png" });
  await chooseGantrySetup(page, author, {
    mount: "option-a1",
    trayCount: "1",
    mode: "full-bake-cycle",
    fault: "none",
  });
  await author.screenshot({ path: "gantry-author.png" });
  await startGantry(page, author);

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

  await chooseGantrySetup(page, author, {
    mount: "option-a2",
    mode: "load-oven",
    fault: "closed-door",
  });
  await startGantry(page, author);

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

  // Verify the full 4-tray, all-rail Plan 24 oven shift (8 settled receipts).
  await chooseGantrySetup(page, author, {
    mount: "option-a1",
    trayCount: "4",
    mode: "full-bake-cycle",
    fault: "none",
  });
  await startGantry(page, author);

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 360000 });
  const shiftOvenReceipts = await page
    .locator('[data-gantry-receipt="oven"]')
    .allTextContents();
  const shiftRackReceipts = await page
    .locator('[data-gantry-receipt="rack"]')
    .allTextContents();
  if (
    shiftOvenReceipts.length !== 4 ||
    shiftRackReceipts.length !== 4 ||
    !shiftOvenReceipts.every((r) => r.includes("PASS")) ||
    !shiftRackReceipts.every((r) => r.includes("PASS"))
  )
    throw new Error(
      `Expected all 8 4-tray shift receipts to pass: ${JSON.stringify({ shiftOvenReceipts, shiftRackReceipts })}`,
    );
  const fourTrayShift = await readGantryValues(page);
  await page.screenshot({ path: "gantry-four-tray-shift-completed.png" });

  const unloadFaults = [];
  for (const [check, reason] of [
    ["closed-door", "oven-door-closed"],
    ["lost-grip", "tray-dropped"],
  ]) {
    await chooseGantrySetup(page, author, {
      mount: "option-a1",
      mode: "unload-to-rack",
      trayCount: "1",
      fault: check,
    });
    await startGantry(page, author);
    await page.locator(`[data-gantry-failure="${reason}"]`).waitFor();
    await page.screenshot({ path: `gantry-unload-${check}.png` });
    unloadFaults.push({ reason, ...(await readGantryValues(page)) });
  }

  return {
    result: "passed",
    unloadFaults,
    scheduledBake: { elapsed, scheduledRack },
    fullBake: { ...fullBake, ovenReceipt, rackReceipt },
    fault: { ...fault, status: faultStatus },
    fourTrayShift: {
      ...fourTrayShift,
      ovenReceipts: shiftOvenReceipts,
      rackReceipts: shiftRackReceipts,
    },
  };
}

async function openGantryForm(page) {
  const back = page.getByRole("button", {
    name: "Back to recipes",
    exact: true,
  });
  if (await back.isVisible()) await back.click();
  const form = page.getByRole("form", {
    name: "Ceiling gantry bake",
    exact: true,
  });
  if (await form.isVisible()) return;
  await openWorkflowCard(page, /^Ceiling gantry bake/);
  await form.waitFor({ state: "visible", timeout: 15000 });
}

async function startGantry(page, author) {
  await author
    .getByRole("button", { name: "Prepare ceiling gantry", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();
}

async function pickGantryOption(page, author, label, value) {
  const group = author.getByRole("radiogroup", { name: label });
  const control = (await group.count()) > 0 ? group : author.getByLabel(label);
  await chooseOption(page, control, { value });
}

async function chooseGantrySetup(page, author, setup) {
  await openGantryForm(page);
  await pickGantryOption(page, author, "Ceiling mount", setup.mount);
  if (setup.trayCount !== undefined)
    await pickGantryOption(page, author, "Shift batch", setup.trayCount);
  await pickGantryOption(page, author, "Operation", setup.mode);
  if (setup.fault !== undefined)
    await pickGantryOption(page, author, "Process check", setup.fault);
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
