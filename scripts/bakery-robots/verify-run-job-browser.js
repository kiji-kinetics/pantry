// Refactor 18, step 5B: the browser production run has one job. Run makes it
// "starting" at once, so Stop shows before the engine reports anything.
// While a job holds the page, a file cannot open and a reload asks first.
// The journey holds the run in the reset of a rerun (the browser digest
// waits), presses Stop there, and checks that the stopped run changed
// nothing. A second Run reaches the engine and completes.
const jobBase = globalThis.bakeryBase ?? "http://127.0.0.1:5188";
const jobEvidence =
  globalThis.bakeryEvidence ?? "output/playwright/refactor-18-run-job";

function jobNotice(page, text) {
  return page
    .locator(".production-panel .production-notice")
    .filter({ hasText: text })
    .waitFor();
}
function jobStatus(page, text, timeout = 240000) {
  return page
    .locator(".production-browser-run p")
    .filter({ hasText: text })
    .waitFor({ timeout });
}
function jobKind(page) {
  return page.locator(".production-browser-run").getAttribute("data-run-job");
}
function waitForJob(page, kind) {
  return page.waitForFunction(
    (expected) =>
      document.querySelector(".production-browser-run")?.dataset.runJob ===
      expected,
    kind,
    { timeout: 240000 },
  );
}
/**
 * Records each job kind that the page shows from now on. On a CI runner one
 * frame of the scene takes seconds, so a poll can miss a short "running".
 */
function recordJobs(page) {
  return page.evaluate(() => {
    const kindNow = () =>
      document.querySelector(".production-browser-run")?.dataset.runJob;
    const seen = [kindNow()];
    window.runJobSeen = seen;
    new MutationObserver(() => {
      const kind = kindNow();
      if (seen.at(-1) !== kind) seen.push(kind);
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-run-job"],
    });
  });
}
function jobShown(page, kind) {
  return page.waitForFunction(
    (expected) => window.runJobSeen.includes(expected),
    kind,
    { timeout: 240000 },
  );
}
function runButton(page) {
  return page.getByRole("button", { name: "Run in browser", exact: true });
}
function stopButton(page) {
  return page.getByRole("button", { name: "Stop simulation", exact: true });
}
function fileInput(page) {
  return page.getByLabel("Open production run or native recording", {
    exact: true,
  });
}
/** True when the page asks the browser to confirm a reload. */
function reloadWarns(page) {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}
/** Saves the run as evidence and returns the text of the file. */
async function saveJobRun(page, name) {
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", { name: "Save production run", exact: true })
      .click(),
  ]);
  await download.saveAs(`${jobEvidence}/${name}.json`);
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}
function holdDigests(page) {
  return page.evaluate(() => {
    const subtle = crypto.subtle;
    const digest = SubtleCrypto.prototype.digest;
    const hold = { on: true, held: 0, waiting: [] };
    window.runJobHold = hold;
    subtle.digest = function heldDigest(...args) {
      if (!hold.on) return digest.apply(subtle, args);
      hold.held += 1;
      return new Promise((resolve, reject) => {
        hold.waiting.push(() =>
          digest.apply(subtle, args).then(resolve, reject),
        );
      });
    };
  });
}
function releaseDigests(page) {
  return page.evaluate(() => {
    const hold = window.runJobHold;
    hold.on = false;
    for (const run of hold.waiting.splice(0)) run();
    return hold.held;
  });
}

async function verifyRunJobBrowser(page) {
  await page.goto(`${jobBase}/workflow-preview.html`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openRobotRehearsal(page);
  await jobNotice(page, "Rehearsal prepared with two recorded trays.");
  await editInputs(page);
  await chooseOption(
    page,
    page.locator(".production-rehearsal-preset .pantry-select-trigger"),
    { label: "Table to rack" },
  );
  await page
    .getByRole("button", { name: "Replace with preset", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Apply rehearsal change", exact: true })
    .click();
  await jobNotice(page, "Table to rack opened from its recorded result.");
  await jobStatus(page, "Every native operation has a result");
  const before = await saveJobRun(page, "before");
  const idle = {
    job: await jobKind(page),
    runShown: await runButton(page).isVisible(),
    warns: await reloadWarns(page),
  };
  if (!idle.runShown || idle.warns)
    throw new Error(`An idle page must hold no job: ${JSON.stringify(idle)}`);

  // 1. A rerun first clears the recorded result; the digest of that reset
  // waits, so the engine reports nothing yet.
  await holdDigests(page);
  await runButton(page).click();
  const starting = {
    job: await jobKind(page),
    stopShown: await stopButton(page).isVisible(),
    runShown: await runButton(page).isVisible(),
    held: await page.evaluate(() => window.runJobHold.held),
    reloadWarns: await reloadWarns(page),
  };
  await page.screenshot({ path: `${jobEvidence}/starting.png` });
  if (!starting.stopShown || starting.runShown)
    throw new Error(
      `Stop must replace Run before any progress: ${JSON.stringify(starting)}`,
    );
  if (starting.job !== "starting")
    throw new Error(`Run must start the job at once: ${starting.job}`);
  if (starting.held === 0)
    throw new Error("The rerun reset did not wait on the held digest.");
  if (!starting.reloadWarns)
    throw new Error("A reload during a run must ask first.");

  // 2. No file candidate opens while the job holds the page.
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const fileRefused = await fileInput(page).isDisabled();
  if (!fileRefused)
    throw new Error("The file input must be disabled during a run.");

  // 3. Stop during the reset: the job stops when the run leaves the reset,
  // and the run keeps its recorded result.
  await stopButton(page).click();
  const stopping = {
    job: await jobKind(page),
    stopDisabled: await stopButton(page).isDisabled(),
    status: await page.locator(".production-browser-run p").innerText(),
  };
  await page.screenshot({ path: `${jobEvidence}/stopping.png` });
  if (stopping.job !== "stopping" || !stopping.stopDisabled)
    throw new Error(`Stop must wait for the run: ${JSON.stringify(stopping)}`);
  const released = await releaseDigests(page);
  await waitForJob(page, "idle");
  const stopped = {
    runShown: await runButton(page).isVisible(),
    reloadWarns: await reloadWarns(page),
    fileEnabled: !(await fileInput(page).isDisabled()),
  };
  if (!stopped.runShown || stopped.reloadWarns || !stopped.fileEnabled)
    throw new Error(
      `A stopped run must free the page: ${JSON.stringify(stopped)}`,
    );
  const afterStop = await saveJobRun(page, "after-stop");
  const unchanged = before === afterStop;
  if (!unchanged)
    throw new Error("A run stopped in its reset must not change the run.");

  // 4. A second Run reaches the engine: it shows its steps, then completes.
  await recordJobs(page);
  await runButton(page).click();
  await jobShown(page, "running");
  const running = await page.locator(".production-browser-run p").innerText();
  await page.screenshot({ path: `${jobEvidence}/running.png` });
  await jobStatus(page, "Browser run complete.");
  const completed = {
    job: await jobKind(page),
    reloadWarns: await reloadWarns(page),
  };
  if (completed.job !== "idle" || completed.reloadWarns)
    throw new Error(
      `A completed run must free the page: ${JSON.stringify(completed)}`,
    );
  await saveJobRun(page, "completed");
  return {
    status: "passed",
    starting,
    stopping,
    released,
    stopped,
    running,
    completed,
    checks: [
      "Run makes the job starting at once; Stop replaces Run before progress",
      "a reload during a run asks first; an idle page does not ask",
      "the file input is disabled while a job holds the page",
      "Stop during the reset waits for the run and disables Stop",
      "the run stopped in its reset saves the same file as before Run",
      "a second Run shows its engine steps and completes",
    ],
  };
}
