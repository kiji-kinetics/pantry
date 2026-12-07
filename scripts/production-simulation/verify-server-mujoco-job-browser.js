// Plan 107, Phase 4: the Portal plays the recording of a server MuJoCo job.
// Run through scripts/bakery-robots/browser-acceptance.mjs on
// server-job-preview.html?recording=<fixture>, where the fixture serves the
// stored run that the journey server-mujoco-job wrote (the real job server
// with the native runner made it, across a killed process and a restore).
//
// The journey checks what a person sees:
//  - the player lists the six robot operations of the run;
//  - the first operation, which the restore interrupted, lasts 29.5 s, and
//    the last one 36.5 s;
//  - at the end of an operation the carrier is one metre from its start, on
//    the rack, and the carrier that Three.js draws is where the samples of
//    MuJoCo record it;
//  - Play moves the time forward, and Pause stops it;
//  - the page fetches no engine file: no Wasm and no model pack.
async function verifyServerMujocoJobBrowser(page) {
  page.setDefaultTimeout(240000);
  await page.setViewportSize({ width: 1200, height: 900 });
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.reload();

  const viewport = page.locator(".job-recording-viewport");
  const output = page.locator(".job-recording-controls output");
  const range = page.getByRole("slider", { name: "Time in the operation" });
  const carrier = async (name) =>
    (await viewport.getAttribute(name)).split(",").map(Number);
  const distance = (first, second) =>
    Math.hypot(
      first[0] - second[0],
      first[1] - second[1],
      first[2] - second[2],
    );
  /** Waits until the scene shows the carrier of the time on the page. */
  async function shown() {
    await page.waitForFunction(() => {
      const element = document.querySelector(".job-recording-viewport");
      return (
        element !== null &&
        element.dataset.carrier !== undefined &&
        element.dataset.carrier === element.dataset.recordedCarrier
      );
    });
    return {
      drawn: await carrier("data-carrier"),
      recorded: await carrier("data-recorded-carrier"),
    };
  }

  // The operations of the run, and the first one at its start.
  await page.locator("#job-recording-operation").click();
  await page.getByRole("option").first().waitFor();
  const operations = await page.getByRole("option").allTextContents();
  if (operations.length !== 6)
    throw new Error(`The player lists ${operations.length} operations.`);
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      document.querySelector(".job-recording-controls output")?.textContent ===
      "0.0 / 29.5 s",
  );
  await page.locator(".job-recording-viewport canvas").waitFor();
  const start = await shown();

  // The end of the operation: the carrier is on the rack.
  await range.focus();
  await page.keyboard.press("End");
  await page.waitForFunction(
    () =>
      document.querySelector(".job-recording-controls output")?.textContent ===
      "29.5 / 29.5 s",
  );
  await page.waitForFunction(
    (from) =>
      document.querySelector(".job-recording-viewport")?.dataset.carrier !==
      from,
    start.drawn.map((value) => value.toFixed(6)).join(","),
  );
  const end = await shown();
  const moved = distance(start.drawn, end.drawn);
  if (moved < 0.9 || moved > 1.1)
    throw new Error(`The carrier moved ${moved.toFixed(3)} m.`);
  if (distance(end.drawn, end.recorded) > 1e-6)
    throw new Error("The drawn carrier differs from the recorded carrier.");
  await page.screenshot({ path: "server-job-recording-end.png" });

  // Play from the start: the time moves, and Pause stops it.
  await page
    .getByRole("button", { name: "From the start", exact: true })
    .click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector(".job-recording-viewport")?.dataset.seconds,
      ) > 2,
  );
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const pausedAt = await viewport.getAttribute("data-seconds");
  await page.waitForTimeout(600);
  if ((await viewport.getAttribute("data-seconds")) !== pausedAt)
    throw new Error("The time moved after Pause.");
  const playing = await shown();
  if (distance(playing.drawn, playing.recorded) > 1e-6)
    throw new Error("The drawn carrier differs from the samples while paused.");

  // The last operation of the run.
  await page.locator("#job-recording-operation").click();
  await page.getByRole("option").last().click();
  await page.waitForFunction(
    () =>
      document.querySelector(".job-recording-controls output")?.textContent ===
      "0.0 / 36.5 s",
  );
  await page.screenshot({ path: "server-job-recording-last.png" });

  const engine = requests.filter((url) =>
    /\/bakery-physics\/(bundles|executions)\//u.test(new URL(url).pathname),
  );
  if (engine.length > 0)
    throw new Error(`The player fetched engine files: ${engine.join(", ")}`);
  return {
    result: "passed",
    operations,
    firstOperation: {
      seconds: 29.5,
      carrierMovedMetres: Number(moved.toFixed(4)),
      endDrawn: end.drawn,
      endRecorded: end.recorded,
    },
    pausedAtSeconds: Number(pausedAt),
    lastOperationSeconds: 36.5,
    engineRequests: engine.length,
    requests: requests.length,
    finalTime: await output.textContent(),
  };
}
