async function panelDesignerJourney(page) {
  const url = new URL("/devices-preview.html?panel", page.url());
  const evidence = "output/playwright";
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(url.href);
  const designer = page.getByRole("button", { name: "Touchscreen designer" });
  await designer.click();
  const screen = page.locator(".panel-screen");
  await screen.getByText("23.4 °C").first().waitFor();
  const zoom = page.getByRole("group", { name: "Zoom", exact: true });
  await zoom.getByRole("button", { name: "Zoom in" }).click();
  const enlarged = await screen.boundingBox();
  if (!enlarged || enlarged.width <= 480)
    throw new Error("Zoom did not enlarge the touchscreen.");
  await zoom.getByRole("button", { name: "Zoom to fit" }).click();
  const reading = page.getByRole("button", { name: "Reading", exact: true });
  await reading.dragTo(screen, { targetPosition: { x: 380, y: 124 } });
  await page.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: /Kiji bench/ }).click();
  await page.getByRole("combobox", { name: "Property" }).click();
  await page.getByRole("option", { name: /Humidity/ }).click();
  await screen.getByText("64%").waitFor();
  const handle = await screen.locator('[data-handle="nw"]').boundingBox();
  const bounds = await screen.boundingBox();
  if (!handle || !bounds) throw new Error("Missing panel or resize handles.");
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(bounds.x + 295, bounds.y + 57, { steps: 6 });
  await page.locator('.pantry-canvas-guide[data-axis="y"]').waitFor();
  await page.screenshot({ path: evidence + "/panel-alignment.png" });
  await page.mouse.up();
  const humidity = screen.locator(".panel-widget").filter({ hasText: "64%" });
  const before = await humidity.boundingBox();
  if (!before || Math.abs(before.y - bounds.y - 56) > 1)
    throw new Error("Top edge did not align.");
  await page.mouse.move(before.x + 40, before.y + 40);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 175, bounds.y + 94, { steps: 6 });
  await page.mouse.up();
  const preview = page.getByRole("button", { name: "Preview", exact: true });
  if (await preview.isEnabled())
    throw new Error("Overlapping widgets allowed a preview.");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText(/Saved in Pantry v1/).waitFor({ timeout: 8000 });
  await page.reload();
  await designer.click();
  await humidity.waitFor();
  const restored = await humidity.boundingBox();
  if (!restored || restored.width !== before.width || restored.x !== before.x)
    throw new Error("The draft lost the resized humidity widget.");
  await page.screenshot({ path: evidence + "/panel-draft.png" });
  await preview.click();
  await page.getByRole("combobox", { name: "Preview state" }).click();
  await page.getByRole("option", { name: "Offline" }).click();
  const panel = page.locator(".guition-preview canvas");
  await panel.waitFor();
  const offline = await panel.getAttribute("aria-label");
  if (
    !offline.includes("12:00") ||
    !offline.includes("offline") ||
    offline.includes("64.0 %")
  )
    throw new Error("Offline measurements or local timers are incorrect.");
  await page.screenshot({ path: evidence + "/panel-offline.png" });
  await page.getByRole("button", { name: "Edit layout" }).click();
  async function bindTemperature(target) {
    await target.getByRole("combobox", { name: "Device" }).click();
    await target.getByRole("option", { name: /Kiji bench/ }).click();
    await target.getByRole("combobox", { name: "Property" }).click();
    await target.getByRole("option", { name: /Temperature/ }).click();
  }
  const templates = page.getByRole("button", {
    name: "Templates",
    exact: true,
  });
  await templates.click();
  await page.getByRole("button", { name: "Bench", exact: true }).click();
  if (await preview.isEnabled())
    throw new Error("Unbound template can be previewed.");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await humidity.waitFor();

  await templates.click();
  await page.getByRole("button", { name: "Fermentation", exact: true }).click();
  await bindTemperature(page);
  await screen.getByText(/Target 24 °C/).waitFor();
  await screen.locator('[data-kind="reading"]').click();
  await page.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: /Kiji bench/ }).click();
  await page.getByRole("combobox", { name: "Property" }).click();
  await page.getByRole("option", { name: /Humidity/ }).click();
  await preview.click();
  await page.getByRole("img", { name: /0.6 °C below.*64.0 %/ }).waitFor();
  await page.screenshot({ path: evidence + "/panel-fermentation.png" });
  await page.getByRole("button", { name: "Edit layout" }).click();

  await templates.click();
  await page
    .getByRole("button", { name: "Refrigeration", exact: true })
    .click();
  await bindTemperature(page);
  const alert = screen.locator('[data-kind="alert"]');
  await alert.getByText(/! Alert > 5 °C/).waitFor();
  const threshold = page.getByRole("spinbutton", { name: /Threshold/ });
  await threshold.fill("23.4");
  await threshold.press("Enter");
  await alert.getByText(/^Alert > 23.4 °C/).waitFor();
  await page.getByRole("combobox", { name: "Alert when" }).click();
  await page.getByRole("option", { name: "Below" }).click();
  await threshold.fill("24");
  await threshold.press("Enter");
  await alert.getByText(/! Alert < 24 °C/).waitFor();
  await screen.locator('[data-kind="trend"]').click();
  await bindTemperature(page);
  await screen.locator('[data-kind="text"]').click();
  const note = page.getByRole("textbox", { name: "Note", exact: true });
  await note.fill("");
  if (await preview.isEnabled()) throw new Error("Blank note accepted.");
  await note.fill("Check door before leaving");
  await page.screenshot({ path: evidence + "/panel-refrigeration.png" });
  await preview.click();
  for (const [mode, expected] of [
    ["Within limit", /25.0 °C.*Within limit.*Trend 25.0 °C/],
    ["Alert triggered", /23.0 °C.*Low.*Trend 23.0 °C/],
    ["Stale", /Temperature Stale.*Trend Stale/],
    ["Offline", /Temperature offline.*Trend offline/],
    ["Fault", /Temperature fault.*Trend fault/],
    ["Current data", /23.4 °C.*Low.*Trend 23.4 °C/],
  ]) {
    await page.getByRole("combobox", { name: "Preview state" }).click();
    await page.getByRole("option", { name: mode, exact: true }).click();
    await page.getByRole("img", { name: expected }).waitFor();
    const labels = await panel.getAttribute("aria-label");
    if (!labels.includes("Check door before leaving"))
      throw new Error("Note lost during preview.");
    if (
      ["Stale", "Offline", "Fault"].includes(mode) &&
      /High|Low|Within limit/.test(labels)
    )
      throw new Error("Unavailable reading retained an alert badge.");
    await panel.screenshot({
      path: evidence + "/guition-" + mode.replace(" ", "-") + ".png",
    });
  }
  await page.getByRole("button", { name: "Edit layout" }).click();
  await page.getByRole("button", { name: "All devices" }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  url.searchParams.set("role", "viewer");
  await page.goto(url.href);
  await page.getByText("Tray cobot", { exact: true }).first().waitFor();
  if (await designer.count()) throw new Error("Viewer can open the designer.");
  return { result: "passed", before, restored };
}
