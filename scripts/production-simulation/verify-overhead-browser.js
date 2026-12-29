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
  await seek.fill("17.4");
  const readings = await viewer.locator(".overhead-readings").innerText();
  if (
    !readings.includes("Minimum arm clearance") ||
    !readings.includes("Placement error")
  )
    throw Error(readings);
  await viewer.getByRole("button", { name: "Play", exact: true }).waitFor();
  await page.screenshot({ path: "overhead-exchange.png" });
  await viewer.getByRole("button", { name: "Close", exact: true }).click();
  await form.getByRole("radio", { name: "Wrist collision" }).check();
  await run.click();
  await viewer.locator('[data-state="stopped"]').waitFor();
  const collision = await result.innerText();
  if (!collision.includes("Collision")) throw Error(collision);
  await page.screenshot({ path: "overhead-wrists.png" });
  return { result: "passed", readings, collision };
}
