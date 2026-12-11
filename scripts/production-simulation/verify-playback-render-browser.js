// Playback render budget (Refactor 16, step 13). For one recipe production
// (Caffe Latte), the workflow simulator's shift replay and the recording
// viewer (Robot rehearsal, the "Table to rack" example), the journey counts
// React commits and WebGL frames while the run plays, and WebGL frames while
// it is paused. A paused, unchanged scene draws no frame, and playback
// time does not pass through React state on each frame. In the recording
// viewer, Next event after the pause goes forward from the paused time.
//
// React commits: a minimal __REACT_DEVTOOLS_GLOBAL_HOOK__ that the page sees
// before React loads. Frames: wrappers of the draw and clear calls of the
// WebGL contexts. One frame is one task of those calls, so a shadow pass or a
// post-processing chain counts one time. (three.js defines render on each
// WebGLRenderer instance, so a wrapper on its prototype sees no call.)
//
// node scripts/bakery-robots/browser-acceptance.mjs \
//   --url http://127.0.0.1:5194/factory-acceptance.html \
//   --journey scripts/production-simulation/verify-playback-render-browser.js \
//   --output <directory> --timeout 900000
async function verifyPlaybackRenderBrowser(page) {
  const origin = new URL(page.url()).origin;
  // Under SwiftShader a scene load blocks the page for about 50 seconds.
  page.setDefaultTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(installRenderCounters);
  const recipe = await measureLatte(page, `${origin}/factory-acceptance.html`);
  const simulator = await measureShiftReplay(
    page,
    `${origin}/workflow-preview.html`,
  );
  const recording = await measureRecordingViewer(
    page,
    `${origin}/workflow-preview.html`,
  );
  const report = { recipe, simulator, recording };
  // The browser console keeps the numbers in the CI log, also on a failure.
  await page.evaluate(function logReport(text) {
    console.log(`[bakery-acceptance] playback render ${text}`);
  }, JSON.stringify(report));
  const failures = [];
  for (const [name, row] of Object.entries(report)) {
    if (row.playing.framesPerSecond <= 0)
      failures.push(`${name}: no frame while playing`);
    if (row.playing.advancedSeconds <= 0)
      failures.push(`${name}: the clock did not advance`);
    if (row.paused.frames !== 0)
      failures.push(`${name}: ${row.paused.frames} frames while paused`);
    if (row.nextEvent !== undefined && !(row.nextEvent.to > row.nextEvent.from))
      failures.push(
        `${name}: Next event went from ${row.nextEvent.from} s to ${row.nextEvent.to} s after the pause`,
      );
    // The gate compares the commits with the frames: a commit at a run event
    // or a stage change is a coarse change, one commit for each frame is not.
    // About one commit each second is the coarse rate. Without a GPU a frame
    // takes one to several seconds, so only a GPU separates the two rates.
    const allowed = Math.max(
      2,
      row.playing.frames / 2,
      Math.ceil(row.playing.seconds),
    );
    if (row.playing.commits > allowed)
      failures.push(
        `${name}: ${row.playing.commits} React commits for ${row.playing.frames} frames of playback`,
      );
  }
  await page.screenshot({ path: "playback-render-simulator.png" });
  if (failures.length > 0)
    throw new Error(`${failures.join("; ")} ${JSON.stringify(report)}`);
  return { result: "passed", ...report, failures };
}

// Runs in the page before any page script.
function installRenderCounters() {
  // Vite serves each module as one request; the default buffer keeps 250.
  performance.setResourceTimingBufferSize(100000);
  const counters = { commits: 0, renders: 0, frames: 0, wrapped: false };
  window.__renderCounters = counters;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject(renderer) {
      const id = this.renderers.size + 1;
      this.renderers.set(id, renderer);
      return id;
    },
    onScheduleFiberRoot() {},
    onCommitFiberRoot() {
      counters.commits += 1;
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
  // three.js defines render on each renderer instance, so the journey counts
  // at the WebGL context: one frame is one task of draw calls and clears.
  let burst = false;
  function endBurst() {
    burst = false;
  }
  function count(method) {
    return function countedCall(...args) {
      counters.renders += 1;
      if (!burst) {
        burst = true;
        counters.frames += 1;
        queueMicrotask(endBurst);
      }
      return method.apply(this, args);
    };
  }
  for (const context of [WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const name of [
      "clear",
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
    ]) {
      const method = context.prototype[name];
      if (typeof method === "function") context.prototype[name] = count(method);
    }
  }
  counters.wrapped = true;
}

async function progress(page, step) {
  await page.evaluate(function logStep(text) {
    console.log(
      `[bakery-acceptance] playback render: ${text} ${JSON.stringify(window.__renderCounters)}`,
    );
  }, step);
}

/** The time of one frame while the run played, in milliseconds. */
function framePeriod(playing) {
  return playing.frames > 0 ? (playing.seconds * 1000) / playing.frames : 25000;
}

/**
 * After a pause, waits until no frame came for two frame periods (at least
 * one second), for one minute at most. A frame that began before the pause
 * then has ended; a scene that keeps drawing never goes quiet.
 */
async function settleAfterPause(page, playing) {
  const quiet = Math.max(1000, 2 * framePeriod(playing));
  const started = Date.now();
  let frames = (await page.evaluate(readCounters)).frames;
  let changed = Date.now();
  while (Date.now() - changed < quiet && Date.now() - started < 60000) {
    await page.waitForTimeout(250);
    const now = (await page.evaluate(readCounters)).frames;
    if (now !== frames) {
      frames = now;
      changed = Date.now();
    }
  }
}

/** The paused window: 10 s, or two frame periods where a frame is slower. */
function pausedWindow(page, clock, playing) {
  return sampleWindow(page, clock, {
    milliseconds: Math.max(10000, 2 * framePeriod(playing)),
  });
}

function readCounters() {
  return { ...window.__renderCounters, now: performance.now() };
}

/**
 * Counts for `milliseconds`, and longer while the window has fewer than
 * `frames` frames, up to `cap` milliseconds. Under SwiftShader on a CI runner
 * one frame takes 1 to 25 s, so a short window can hold no frame.
 */
async function sampleWindow(page, clock, { milliseconds, frames = 0, cap }) {
  const startTime = await clock();
  const start = await page.evaluate(readCounters);
  await page.waitForTimeout(milliseconds);
  let end = await page.evaluate(readCounters);
  while (end.frames - start.frames < frames && end.now - start.now < cap) {
    await page.waitForTimeout(250);
    end = await page.evaluate(readCounters);
  }
  const endTime = await clock();
  const seconds = (end.now - start.now) / 1000;
  return {
    seconds: Number(seconds.toFixed(2)),
    commits: end.commits - start.commits,
    frames: end.frames - start.frames,
    glCalls: end.renders - start.renders,
    commitsPerSecond: Number(
      ((end.commits - start.commits) / seconds).toFixed(2),
    ),
    framesPerSecond: Number(((end.frames - start.frames) / seconds).toFixed(2)),
    advancedSeconds: Number((endTime - startTime).toFixed(2)),
  };
}

async function measureLatte(page, url) {
  await page.goto(url);
  await waitForBakeryScene(page);
  await page.getByRole("button", { name: "Recipes", exact: true }).click();
  await page
    .getByRole("button", { name: "← Back", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: /^Caffe latte/ }).click();
  const form = page.getByRole("form", {
    name: "Caffe latte recipe",
    exact: true,
  });
  await form.waitFor({ timeout: 30000 });
  const framesBeforeLatte = (await page.evaluate(readCounters)).frames;
  await form
    .getByRole("button", { name: "Prepare caffe latte", exact: true })
    .click();
  const workspace = page.getByRole("region", { name: "Persistent production" });
  await workspace.waitFor({ timeout: 30000 });
  await progress(page, "latte prepared");
  // Wait for the MuJoCo WASM solver and the latte station's own first frame
  // before measuring steady-state playback render budget.
  await workspace
    .locator('[data-mujoco-status="ready"]')
    .waitFor({ state: "visible", timeout: 120000 });
  await page.waitForFunction(
    function stationDrawn(before) {
      return window.__renderCounters.frames > before;
    },
    framesBeforeLatte,
    { timeout: 240000, polling: 250 },
  );
  await progress(page, "station drawn");
  await page.waitForTimeout(1500);
  const clockText = workspace.getByLabel("Simulation seconds", { exact: true });
  async function clock() {
    return Number(await clockText.textContent());
  }
  // The latte run ends after about 56 simulated seconds, about 10 s of
  // playback, so the window is short: it ends at the first frame after 3 s,
  // or at 6 s. A CI runner draws one latte frame in about 3 s, and the pause
  // click then waits for two more frames.
  await workspace
    .getByRole("button", { name: "Start production", exact: true })
    .click();
  await page.waitForTimeout(500);
  const playing = await sampleWindow(page, clock, {
    milliseconds: 3000,
    frames: 1,
    cap: 6000,
  });
  const status = await workspace
    .getByLabel("Execution status", { exact: true })
    .textContent();
  if (status !== "running")
    throw new Error(`The latte run stopped during the measurement: ${status}`);
  await workspace
    .getByRole("button", { name: "Pause production run", exact: true })
    .click();
  await settleAfterPause(page, playing);
  const paused = await pausedWindow(page, clock, playing);
  await page.screenshot({ path: "playback-render-latte.png" });
  return { name: "Caffe Latte recipe production", playing, paused };
}

async function measureShiftReplay(page, url) {
  await page.goto(url);
  await waitForBakeryScene(page);
  await page.waitForTimeout(1500);
  const clockText = page.getByLabel("Simulated time", { exact: true });
  async function clock() {
    const [hours, minutes, seconds] = (await clockText.textContent())
      .trim()
      .split(":")
      .map(Number);
    return hours * 3600 + minutes * 60 + seconds;
  }
  const controls = page.getByRole("group", {
    name: "Playback controls",
    exact: true,
  });
  await controls
    .getByRole("button", { name: "Play shift", exact: true })
    .click();
  await page.waitForTimeout(500);
  const playing = await sampleWindow(page, clock, {
    milliseconds: 5000,
    frames: 2,
    cap: 20000,
  });
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await settleAfterPause(page, playing);
  const paused = await pausedWindow(page, clock, playing);
  return { name: "Workflow simulator shift replay", playing, paused };
}

async function measureRecordingViewer(page, url) {
  await page.goto(url);
  await openRecordingViewer(page);
  const viewer = page.locator(".physics-replay");
  await viewer.getByRole("button", { name: /^Table to rack/ }).click();
  await viewer
    .getByRole("button", { name: "Rehearse this recording", exact: true })
    .waitFor();
  // The viewer loads its own scene; a person waits until it shows the robot.
  await page.waitForFunction(
    function recordingSceneDrawn() {
      return (
        window.__renderCounters.frames > 0 &&
        document.querySelector(".physics-scene-status") === null
      );
    },
    null,
    { timeout: 240000, polling: 250 },
  );
  await progress(page, "recording scene drawn");
  await page.waitForTimeout(1500);
  const position = viewer.getByRole("slider", {
    name: "Recording position",
    exact: true,
  });
  async function clock() {
    return Number(await position.inputValue());
  }
  const controls = viewer.getByRole("group", {
    name: "Playback controls",
    exact: true,
  });
  await controls
    .getByRole("button", { name: "Play recording", exact: true })
    .click();
  await page.waitForTimeout(500);
  const playing = await sampleWindow(page, clock, {
    milliseconds: 5000,
    frames: 2,
    cap: 20000,
  });
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await settleAfterPause(page, playing);
  const paused = await pausedWindow(page, clock, playing);
  await page.screenshot({ path: "playback-render-recording.png" });
  // React state holds no frame time, but a pause keeps the time that the
  // person sees: Next event goes forward from it.
  const from = await clock();
  await controls
    .getByRole("button", { name: "Next event", exact: true })
    .click();
  let to = from;
  for (let attempt = 0; attempt < 40 && to === from; attempt++) {
    await page.waitForTimeout(250);
    to = await clock();
  }
  return {
    name: "Recording viewer, Table to rack",
    playing,
    paused,
    nextEvent: { from, to },
  };
}
