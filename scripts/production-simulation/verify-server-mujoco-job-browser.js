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
