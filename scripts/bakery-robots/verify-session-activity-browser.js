const activityBase = globalThis.bakeryBase ?? "http://127.0.0.1:5188";

function activityRunButton(page) {
  return page.getByRole("button", { name: "Run in browser", exact: true });
}
function activityFileInput(page) {
  return page.getByLabel("Open production run or native recording", {
    exact: true,
  });
}
function activityNotice(page) {
  return page.locator(".production-panel .production-notice").first();
}
function holdFileReads(page) {
  return page.evaluate(() => {
    const text = Blob.prototype.text;
    const hold = { on: true, held: 0, waiting: [] };
    window.activityHold = hold;
    Blob.prototype.text = function heldText() {
      if (!hold.on) return text.call(this);
      hold.held += 1;
      return new Promise((resolve, reject) => {
        hold.waiting.push(() => text.call(this).then(resolve, reject));
      });
    };
  });
}
function releaseFileReads(page) {
  return page.evaluate(() => {
    const hold = window.activityHold;
    hold.on = false;
    for (const run of hold.waiting.splice(0)) run();
    return hold.held;
  });
}

async function verifySessionActivityBrowser(page) {
  await page.goto(`${activityBase}/workflow-preview.html`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMultiBatchProduction(page);
  await page
    .locator(".production-panel .production-notice")
    .filter({ hasText: "Production prepared." })
    .waitFor({ timeout: 60000 });
  await activityRunButton(page).waitFor({ timeout: 30000 });
  const before = { runEnabled: await activityRunButton(page).isEnabled() };
  if (!before.runEnabled)
    throw new Error("Run in browser must be enabled on a prepared production.");

  await holdFileReads(page);
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await activityFileInput(page).setInputFiles({
    name: "not-a-run.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ kind: "not-a-run" })),
  });
  await page.waitForFunction(() => window.activityHold.held > 0);
  const reading = {
    notice: await activityNotice(page).innerText(),
    runEnabled: await activityRunButton(page).isEnabled(),
    fileEnabled: await activityFileInput(page).isEnabled(),
  };
  await page.screenshot({ path: `${globalThis.bakeryEvidence}/reading.png` });
  if (reading.runEnabled || reading.fileEnabled)
    throw new Error(
      `A file read must hold the page: ${JSON.stringify(reading)}`,
    );

  await editInputs(page);
  const robot = page.getByRole("checkbox", {
    name: "Use Robot cold transfer",
    exact: true,
  });
  const robotBefore = await robot.first().isChecked();
  await robot.first().click();
  const robotAfter = await robot.first().isChecked();
  if (robotAfter === robotBefore)
    throw new Error("The draft edit during the read did not apply.");

  const released = await releaseFileReads(page);
  await page
    .waitForFunction(
      () =>
        !document
          .querySelector(".production-panel .production-notice")
          ?.textContent?.includes("Reading file"),
      undefined,
      { timeout: 15000 },
    )
    .catch(() => undefined);
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const after = {
    notice: await activityNotice(page).innerText(),
    runEnabled: await activityRunButton(page).isEnabled(),
    fileEnabled: await activityFileInput(page).isEnabled(),
  };
  await page.screenshot({
    path: `${globalThis.bakeryEvidence}/after-read.png`,
  });
  if (
    /Reading file/u.test(after.notice) ||
    !after.runEnabled ||
    !after.fileEnabled
  )
    throw new Error(
      `The read must end and free the page: ${JSON.stringify(after)}`,
    );

  await activityRunButton(page).click();
  await page.waitForFunction(
    () =>
      ["starting", "running"].includes(
        document.querySelector(".production-browser-run")?.dataset.runJob,
      ),
    undefined,
    { timeout: 30000 },
  );
  await page
    .getByRole("button", { name: "Stop simulation", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".production-browser-run")?.dataset.runJob ===
      "idle",
    undefined,
    { timeout: 60000 },
  );
  return {
    status: "passed",
    reading,
    draftEdit: { robotBefore, robotAfter },
    released,
    after,
    checks: [
      "a file read holds the page: Run and the file input are disabled",
      "a draft edit during the read applies",
      "the read ends with its own notice, and the page is free again",
      "Run starts a browser run after the read, and Stop ends it",
    ],
  };
}
