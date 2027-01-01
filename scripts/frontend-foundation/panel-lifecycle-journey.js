async (page) => {
  const fixtures = JOURNEY_FIXTURES;
  const folder = JOURNEY_ARTIFACTS;
  const portal = "http://127.0.0.1:3174";
  const session = await page.request.post(
    "http://127.0.0.1:8874/test/session?user=Owner",
  );
  if (!session.ok()) throw new Error("Owner session failed");
  const context = await page
    .context()
    .browser()
    .newContext({
      viewport: { width: 480, height: 480 },
    });
  const display = await context.newPage();
  try {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto(
      portal + "/devices-preview.html?organisation=" + fixtures.organisationId,
    );
    await page.getByRole("button", { name: "Touchscreen designer" }).click();
    await page.getByRole("button", { name: /Touchscreens/ }).click();
    await display.goto(portal + "/tv?panel");
    const code = await display.locator(".tv-code").innerText();
    await page.getByLabel("Panel name").fill("Test bench");
    await page.getByLabel("Pairing code").fill(code);
    await page.getByRole("button", { name: "Pair touchscreen" }).click();
    await display.getByText("No published layout").waitFor({ timeout: 12000 });
    const row = page
      .locator(".panel-release")
      .filter({ hasText: "Test bench" });
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await row.getByText("Connected", { exact: true }).waitFor();
    await row.getByText(/Firmware Pantry browser/).waitFor();
    await row.getByRole("button", { name: "Rename" }).click();
    await row.getByLabel("Panel name").fill("Proofing bench");
    await row.getByRole("button", { name: "Save name" }).click();
    const renamed = page
      .locator(".panel-release")
      .filter({ hasText: "Proofing bench" });
    await renamed
      .getByRole("button", { name: "Identify", exact: true })
      .click();
    await renamed.getByText("Identification requested").waitFor();
    const suffix = await renamed.locator("code").innerText();
    const banner = display.getByRole("status");
    await banner.getByText("Proofing bench").waitFor({ timeout: 22000 });
    if ((await banner.locator("code").innerText()) !== suffix)
      throw new Error("The panel has another identifier");
    await display.getByText("No published layout").waitFor();
    await display.screenshot({ path: folder + "/identify.png" });
    await page.screenshot({ path: folder + "/contact.png" });
    await context.setOffline(true);
    await banner.waitFor({ state: "detached" });
    await display.getByText("Offline", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Touchscreen designer" }).click();
    await page.getByRole("button", { name: /Touchscreens/ }).click();
    await renamed.getByText("No published layout").waitFor();
    return {
      result: "passed",
      firmware: "Pantry browser/1",
      name: "Proofing bench",
      identified: true,
    };
  } catch (error) {
    await page.screenshot({ path: folder + "/editor-error.png" });
    await display.screenshot({ path: folder + "/display-error.png" });
    return {
      result: "failed",
      error: String(error),
      editor: (await page.locator("body").innerText()).slice(-700),
    };
  } finally {
    await context.close();
  }
};
