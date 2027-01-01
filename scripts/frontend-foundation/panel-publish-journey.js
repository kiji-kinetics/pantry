async (page) => {
  const fixtures = JOURNEY_FIXTURES;
  const folder = JOURNEY_ARTIFACTS;
  const portal = "http://127.0.0.1:3174";
  const session = await page.request.post(
    "http://127.0.0.1:8874/test/session?user=Owner",
  );
  if (!session.ok()) throw new Error("Owner session failed");
  const panelContext = await page
    .context()
    .browser()
    .newContext({ viewport: { width: 480, height: 480 } });
  const panel = await panelContext.newPage();
  try {
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.goto(
      portal + "/devices-preview.html?organisation=" + fixtures.organisationId,
    );
    const editor = page.getByRole("button", { name: "Touchscreen designer" });
    await editor.click();
    const label = page.getByRole("textbox", { name: "Display label" });
    await label.fill("First rest");
    for (const [field, value] of [
      ["Y", "64"],
      ["W", "448"],
      ["H", "200"],
    ]) {
      const input = page.getByRole("spinbutton", { name: field, exact: true });
      await input.fill(value);
      await input.press("Enter");
    }
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText(/Saved in Pantry/).waitFor({ timeout: 8000 });
    await page.reload();
    await editor.click();
    if ((await label.inputValue()) !== "First rest")
      throw new Error("Server draft was not restored");
    await panel.goto(portal + "/tv?panel");
    const code = await panel.locator(".tv-code").innerText();
    await page.getByRole("button", { name: /Touchscreens/ }).click();
    await page.getByLabel("Panel name").fill("Pastry bench");
    await page.getByLabel("Pairing code").fill(code);
    await page.getByRole("button", { name: "Pair touchscreen" }).click();
    await panel.getByText("No published layout").waitFor({ timeout: 12000 });
    await panelContext.setOffline(true);
    const publish = page.getByRole("button", {
      name: "Publish layout",
      exact: true,
    });
    await publish.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Publish layout" })
      .click();
    await page.getByText("Pending · v1").waitFor({ timeout: 8000 });
    await page.screenshot({ path: folder + "/pending.png" });
    await panelContext.setOffline(false);
    await panel.getByText("First rest").waitFor({ timeout: 22000 });
    const displayed = await panel.locator(".panel-widget").boundingBox();
    if (!displayed || displayed.width !== 448 || displayed.y !== 64)
      throw new Error("Published geometry changed");
    await panel.getByRole("button", { name: /Start/ }).click();
    await panel.getByText("Pause").waitFor();
    await panel.screenshot({ path: folder + "/applied.png" });
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText("Applied · v1").waitFor({ timeout: 20000 });
    await panelContext.setOffline(true);
    await panel.getByText("Offline").waitFor();
    await panel.getByText("Pause").waitFor();
    await panelContext.setOffline(false);
    await label.fill("Unpublished rest");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText(/Saved in Pantry v2/).waitFor({ timeout: 8000 });
    await panel.reload();
    await panel.getByText("First rest").waitFor();
    await panel.getByText("Pause").waitFor({ timeout: 5000 });
    await page.screenshot({ path: folder + "/devices.png" });
    await page.getByRole("textbox", { name: "Layout name" }).fill("Proofing");
    await page.getByRole("button", { name: "Save as new layout" }).click();
    await page.getByText(/Saved in Pantry v1/).waitFor({ timeout: 8000 });
    await page.getByRole("combobox", { name: "Layout", exact: true }).click();
    await page.getByRole("option", { name: "Bench", exact: true }).click();
    await page.getByText(/Saved in Pantry v2/).waitFor({ timeout: 8000 });
    await page.getByRole("combobox", { name: "Published versions" }).click();
    await page.getByRole("option", { name: "v1", exact: true }).click();
    await page.getByRole("button", { name: "Load for review" }).click();
    if ((await label.inputValue()) !== "First rest")
      throw new Error("The earlier layout was not loaded for review");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText(/Saved in Pantry v3/).waitFor({ timeout: 8000 });
    await page.getByRole("button", { name: /Touchscreens/ }).click();
    await page.getByText("Applied · v1").waitFor();
    await publish.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Publish layout" })
      .click();
    await page.getByText("Pending · v2").waitFor({ timeout: 8000 });
    await panel.reload();
    await panel.getByText("v2", { exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText("Applied · v2").waitFor({ timeout: 20000 });
    await page.screenshot({ path: folder + "/restored.png" });
    await page.getByRole("button", { name: "Unpair", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Unpair" })
      .click();
    await page.getByText("No touchscreens paired.").waitFor();
    await panel.reload();
    await panel.locator(".tv-code").waitFor({ timeout: 12000 });
    return { result: "passed", draft: 3, applied: 2, revoked: true };
  } catch (error) {
    await page.screenshot({ path: folder + "/editor-error.png" });
    await panel.screenshot({ path: folder + "/panel-error.png" });
    return {
      result: "failed",
      error: String(error),
      page: (await page.locator("body").innerText()).slice(-700),
    };
  } finally {
    await panelContext.close();
  }
};
