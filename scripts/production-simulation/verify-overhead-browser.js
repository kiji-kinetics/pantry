async function verifyOverheadBrowser(page) {
  await page.setViewportSize({ width: 1440, height: 940 });
  await openWorkflowCard(page, /^Two-arm overhead gantry/);
  const title = "Two-arm overhead gantry";
  const form = page.getByRole("form", { name: title });
  const scenario = form.getByRole("combobox");
  const run = form.getByRole("button", { name: "Run exchange" });
  const viewer = page.getByRole("dialog", { name: title });
  await run.click();
  await viewer.locator('[data-state="running"]').waitFor();
  await viewer.getByRole("button", { name: "Stop and close" }).click();
  await viewer.waitFor({ state: "hidden" });
  await chooseOption(page, scenario, { value: "heavy-tray" });
  await run.click();
  const result = viewer.locator(".overhead-result");
  await viewer
    .locator(
      '[data-state="completed"],[data-state="failed"],[data-state="stopped"]',
    )
    .waitFor({ timeout: 150000 });
  if ((await result.getAttribute("data-state")) !== "completed")
    throw Error(await result.innerText());
  const seek = viewer.getByRole("slider", { name: "Replay time" });
  await viewer
    .getByRole("button", { name: "Loader · Pickup", exact: true })
    .click();
  await viewer
    .getByRole("button", { name: "Loader", pressed: true, exact: true })
    .waitFor();
  const pickup = await seek.inputValue();
  if (Number(pickup) < 16 || Number(pickup) > 16.5)
    throw Error("Pickup inspection missed the fresh tray lift at " + pickup);
  await viewer
    .getByRole("button", { name: "Quarter speed", pressed: true })
    .waitFor();
  await page.screenshot({ path: "overhead-grip.png" });
  await seek.fill("17.4");
  const readings = await viewer.locator(".overhead-readings").innerText();
  if (
    !readings.includes("Minimum arm clearance") ||
    !readings.includes("Placement error")
  )
    throw Error(readings);
  await viewer.getByRole("button", { name: "Play", exact: true }).waitFor();
  await viewer.getByRole("button", { name: "Overview" }).click();
  await viewer.getByRole("button", { name: "Follow" }).click();
  await page.screenshot({ path: "overhead-exchange.png" });
  await seek.fill("18.9");
  await viewer.getByRole("button", { name: "Play", exact: true }).click();
  await viewer
    .locator("output")
    .filter({ hasText: /^(19|2[0-9])\./ })
    .waitFor();
  await viewer.getByRole("button", { name: "Pause", exact: true }).click();
  await viewer
    .getByRole("button", { name: "Unloader · Set-down", exact: true })
    .click();
  const landing = await seek.inputValue();
  if (Number(landing) < 21.3 || Number(landing) > 22)
    throw Error("Set-down inspection missed the rack at " + landing);
  await viewer
    .getByRole("button", { name: "Unloader", pressed: true, exact: true })
    .waitFor();
  await page.screenshot({ path: "overhead-rack.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "wrist-conflict" });
  await run.click();
  await viewer.locator('[data-state="stopped"]').waitFor();
  const collision = await result.innerText();
  if (!collision.includes("Collision")) throw Error(collision);
  await page.screenshot({ path: "overhead-wrists.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "missing-rack" });
  await run.click();
  await viewer
    .locator('[data-state="stopped"],[data-state="failed"]')
    .waitFor({ timeout: 150000 });
  const unsupported = await result.innerText();
  if (!unsupported.includes("jaws stayed closed")) throw Error(unsupported);
  await page.screenshot({ path: "overhead-missing-rack.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "slipping-tray" });
  await run.click();
  await viewer.locator('[data-state="stopped"]').waitFor({ timeout: 150000 });
  const slip = await result.innerText();
  if (!slip.includes("slipped")) throw Error(slip);
  const stopTime = Number(await seek.inputValue());
  await viewer.getByRole("button", { name: "Review last second" }).click();
  await viewer
    .getByRole("button", { name: "Quarter speed", pressed: true })
    .waitFor();
  const reviewTime = Number(await seek.inputValue());
  if (reviewTime < stopTime - 1.01 || reviewTime >= stopTime)
    throw Error("The slip replay missed the final second");
  await viewer.getByRole("button", { name: "Replay", exact: true }).waitFor();
  await page.screenshot({ path: "overhead-slip.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "cycle-12" });
  await run.click();
  await viewer
    .locator(
      '[data-state="completed"],[data-state="stopped"],[data-state="failed"]',
    )
    .waitFor({ timeout: 150000 });
  if ((await result.getAttribute("data-state")) !== "completed")
    throw Error(await result.innerText());
  await viewer
    .getByRole("button", { name: "Heat map", pressed: true })
    .waitFor();
  await viewer.getByRole("button", { name: "Review retry" }).click();
  await viewer
    .getByRole("button", { name: "Unloader", exact: true, pressed: true })
    .waitFor();
  await viewer
    .getByRole("button", { name: "Quarter speed", pressed: true })
    .waitFor();
  await viewer.getByText(/Aligning with tab/).waitFor();
  await viewer.getByRole("button", { name: "Pause", exact: true }).click();
  const correction = await viewer.locator(".overhead-retry").innerText();
  if (!correction.includes("samples") || !correction.includes("spread"))
    throw Error(correction);
  await page.screenshot({ path: "overhead-realignment.png" });
  await viewer.getByRole("button", { name: "Play", exact: true }).click();
  await viewer.getByText(/Grip confirmed on retry/).waitFor();
  await page.screenshot({ path: "overhead-recovered.png" });
  const profile = viewer.locator(".overhead-temperature");
  await seek.fill("20");
  const inTransit = await profile.innerText();
  const inspection = viewer.getByRole("slider", {
    name: "Cold inspection cycle",
  });
  const cold = viewer.locator(".overhead-cycles");
  const twelveCycles = await cold.innerText();
  await inspection.fill("1");
  const firstCycle = await cold.innerText();
  if (firstCycle === twelveCycles || (await seek.inputValue()) !== "20")
    throw Error(
      "Cold inspection did not change independently of live playback",
    );
  await inspection.fill("12");
  if ((await cold.innerText()) !== twelveCycles)
    throw Error("Cycle selection changed the permanent shape");
  const loadedShape = await profile
    .locator("polyline")
    .first()
    .getAttribute("points");
  await page.screenshot({ path: "overhead-carry-temperature.png" });
  await viewer.getByRole("button", { name: "Rack", exact: true }).click();
  await seek.fill("39.5");
  const cooled = await profile.innerText();
  if (
    cooled === inTransit ||
    loadedShape ===
      (await profile.locator("polyline").first().getAttribute("points"))
  )
    throw Error("Heat map did not follow cooling and unloading");
  await page.screenshot({ path: "overhead-cooled.png" });
  await seek.fill("20");
  if ((await profile.innerText()) !== inTransit)
    throw Error("Seeking changed the tray temperature history");
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "warped-tab" });
  await run.click();
  await viewer
    .locator(
      '[data-state="completed"],[data-state="stopped"],[data-state="failed"]',
    )
    .waitFor({ timeout: 150000 });
  if ((await result.getAttribute("data-state")) !== "completed")
    throw Error(await result.innerText());
  await viewer.getByRole("button", { name: "Review alignment" }).click();
  await viewer
    .getByRole("button", { name: "Unloader", exact: true, pressed: true })
    .waitFor();
  const head = viewer.locator(".overhead-angle b").first();
  await seek.fill("14");
  const matched = parseFloat(await head.innerText());
  if (!(Math.abs(matched - 0.25) < 0.02))
    throw Error("Head did not follow the warped tab at pickup");
  await page.screenshot({ path: "overhead-tab-aligned.png" });
  await viewer.getByRole("button", { name: "Unloader · Set-down" }).click();
  await seek.fill("22.16");
  const seated = parseFloat(await head.innerText());
  if (!(seated > matched && seated < 0.3))
    throw Error("Gripper did not adjust as the rack took the load");
  await page.screenshot({ path: "overhead-tab-seated.png" });
  await seek.fill("23");
  if (parseFloat(await head.innerText()) !== 0)
    throw Error("The empty gripper did not return to centre");
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await chooseOption(page, scenario, { value: "blocked-view" });
  await run.click();
  await viewer.locator('[data-state="stopped"]').waitFor({ timeout: 150000 });
  const blocked = await result.innerText();
  if (
    !blocked.includes("camera lost sight") ||
    (await viewer.getByRole("button", { name: "Review retry" }).count())
  )
    throw Error(blocked);
  await page.screenshot({ path: "overhead-occluded.png" });
  return {
    matched,
    seated,
    firstCycle,
    twelveCycles,
    inTransit,
    cooled,
    blocked,
    result: "passed",
    pickup,
    landing,
    readings,
    collision,
    unsupported,
    slip,
    correction,
  };
}
