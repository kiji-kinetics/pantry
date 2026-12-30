async function verifyOverheadBrowser(page) {
  await page.setViewportSize({ width: 1440, height: 940 });
  await openWorkflowCard(page, /^Two-arm overhead gantry/);
  const title = "Two-arm overhead gantry";
  const form = page.getByRole("form", { name: title });
  const run = form.getByRole("button", { name: "Run exchange" });
  const viewer = page.getByRole("dialog", { name: title });
  await run.click();
  await viewer.locator('[data-state="running"]').waitFor();
  await viewer.getByRole("button", { name: "Stop and close" }).click();
  await viewer.waitFor({ state: "hidden" });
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
  await seek.fill("15.96");
  await viewer.getByRole("button", { name: "Loader", exact: true }).click();
  await viewer
    .getByRole("button", { name: "Loader", pressed: true, exact: true })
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
  // Resume just before the rack shot, then inspect the landed tray.
  await seek.fill("18.9");
  await viewer.getByRole("button", { name: "Quarter speed" }).click();
  await viewer.getByRole("button", { name: "Play", exact: true }).click();
  await viewer
    .locator("output")
    .filter({ hasText: /^(19|2[0-9])\./ })
    .waitFor();
  await viewer.getByRole("button", { name: "Pause", exact: true }).click();
  await seek.fill("21.9");
  await viewer.getByRole("button", { name: "Follow", pressed: true }).waitFor();
  await page.screenshot({ path: "overhead-rack.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  const scenario = form.getByRole("combobox");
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
  return { result: "passed", readings, collision, unsupported };
}
