// Review of Refactor 18 (2026-12-07): the open of a run session has the time
// limit of a job. Run through scripts/bakery-robots/browser-acceptance.mjs on
// workflow-preview.html.
//
// A production run starts its engine worker, boots it and begins the run.
// Before this fix the open had no limit: a worker that did not answer left
// the page on "Opening factory…" with no way to run again, and the worker
// stayed until the tab closed, also after the person left the run.
//
// The page drops one request on its way to the engine worker, so the worker
// never answers it. The journey has three cases on one page, with a fake page
// clock:
//  1. the boot gets no answer: after the limit the run fails with a message,
//     its worker ends, and "Run again" is there;
//  2. a person leaves a run whose boot gets no answer: its worker ends at
//     once;
//  3. the begin gets no answer: the same failure, and "Run again" then runs
//     the production.
const OPEN_FAILED = "The engine did not open in time. Run it again.";

/** The footer of the run names its last notice. */
function openFailure(page) {
  return page.getByRole("button", { name: new RegExp(`^${OPEN_FAILED}`, "u") });
}

function engineWorkers(page) {
  return page.evaluate(() => ({ ...globalThis.engineWorkerWatch }));
}

/** The next request of this kind gets no answer. */
async function dropNext(page, kind) {
  await page.evaluate((request) => {
    globalThis.engineWorkerWatch.hang = request;
  }, kind);
}

async function waitForDrop(page, count) {
  await page.waitForFunction(
    (dropped) => globalThis.engineWorkerWatch.dropped === dropped,
    count,
    { timeout: 60000 },
  );
}

/** The two-cell route, ready to start: every worker of the preparation ended. */
async function prepareTwoCellRoute(page) {
  await page
    .getByRole("button", { name: "Prepare two-cell route", exact: true })
    .click();
  const start = page.getByRole("button", {
    name: "Start production",
    exact: true,
  });
  await start.waitFor({ timeout: 125000 });
  return start;
}

/** The run fails at the limit, and not before it. */
async function passOpenLimit(page) {
  const opening = page.getByRole("button", {
    name: "Opening factory…",
    exact: true,
  });
  await opening.waitFor({ timeout: 10000 });
  await page.clock.runFor(60000);
  if (!(await opening.isVisible()))
    throw new Error("The open ended before its limit.");
  await page.clock.fastForward(66000);
  await openFailure(page).waitFor({ timeout: 10000 });
  const again = page.getByRole("button", { name: "Run again", exact: true });
  if (!(await again.isEnabled()))
    throw new Error("A run that did not open offers no enabled Run again.");
  return again;
}

/**
 * An init script: the person answers OK when the page asks to stop a run.
 * The browser command loses the result of a journey after a native dialog.
 */
function acceptStopQuestion() {
  globalThis.confirm = () => true;
}

/** A person leaves the run: each engine worker of the page ends. */
async function leaveRun(page) {
  await page
    .getByRole("button", { name: "Back to recipes", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      globalThis.engineWorkerWatch.ended ===
      globalThis.engineWorkerWatch.started,
    null,
    { timeout: 10000 },
  );
  return engineWorkers(page);
}

async function verifyRunOpenLimitBrowser(page) {
  await page.addInitScript(watchEngineWorkers);
  await page.addInitScript(acceptStopQuestion);
  await page.clock.install();
  await page.goto(`${globalThis.bakeryBase}/workflow-preview.html`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openRecipeAuthors(page);
  const start = await prepareTwoCellRoute(page);
  const prepared = await engineWorkers(page);
  if (prepared.started !== prepared.ended)
    throw new Error(
      `The preparation kept a worker: ${JSON.stringify(prepared)}`,
    );

  // 1. The boot gets no answer.
  await dropNext(page, "boot");
  await start.click();
  await waitForDrop(page, 1);
  const again = await passOpenLimit(page);
  const bootExpired = await engineWorkers(page);
  if (
    bootExpired.started !== prepared.started + 1 ||
    bootExpired.ended !== bootExpired.started
  )
    throw new Error(
      `The worker of an open past its limit must end: ${JSON.stringify({ prepared, bootExpired })}`,
    );
  await page.screenshot({ path: "run-open-limit-boot.png" });

  // 2. A person leaves a run whose boot gets no answer.
  await dropNext(page, "boot");
  await again.click();
  await waitForDrop(page, 2);
  const left = await leaveRun(page);

  // 3. The begin gets no answer. Then the run starts again and runs.
  await openRecipeAuthors(page);
  const startAgain = await prepareTwoCellRoute(page);
  const preparedAgain = await engineWorkers(page);
  await dropNext(page, "begin");
  await startAgain.click();
  await waitForDrop(page, 3);
  const afterBegin = await passOpenLimit(page);
  const beginExpired = await engineWorkers(page);
  if (
    beginExpired.started !== preparedAgain.started + 1 ||
    beginExpired.ended !== beginExpired.started
  )
    throw new Error(
      `The worker of a begin past its limit must end: ${JSON.stringify({ preparedAgain, beginExpired })}`,
    );
  await afterBegin.click();
  const pause = page.getByRole("button", {
    name: "Pause production run",
    exact: true,
  });
  await pause.waitFor({ timeout: 125000 });
  // The limit of the open does not end a run that opened.
  await page.clock.fastForward(126000);
  await page.clock.runFor(2000);
  const failedLater = await openFailure(page).count();
  const running = await engineWorkers(page);
  if (failedLater !== 0 || running.ended !== running.started - 1)
    throw new Error(
      `A run that opened must go on: ${JSON.stringify({ failedLater, running })}`,
    );
  await page.screenshot({ path: "run-open-limit-running.png" });
  const closed = await leaveRun(page);

  return {
    result: "passed",
    message: OPEN_FAILED,
    workers: { prepared, bootExpired, left, beginExpired, running, closed },
    checks: [
      "a boot with no answer fails the run at the 125-second limit, not before",
      "the worker of that open ends, and Run again is enabled",
      "leaving a run whose boot has no answer ends its worker at once",
      "a begin with no answer fails the same way",
      "Run again then opens the run, and the limit does not end it",
    ],
  };
}
