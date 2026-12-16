// Pie Pastry Bench MuJoCo 4.0.0 deformable `flexcomp` (`elastic2d="both"`) WebGL journey:
// open recipe author, run shortcrust sheeting + checkpoint continuation into puff-lid
// draping in the browser Wasm worker, inspect 81-vertex / 128-triangle deformable shell
// across camera presets, verify results telemetry, then inject the unfloured-bench fault
// and verify rejection + 14 g T55 flour recovery. Last, the agent changes the
// recipe, the run of the new recipe fails, and the agent reads that recipe
// with no run of the old one (Refactor 18, step 8).
async function verifyPastryBenchBrowser(page) {
  await page.route("**/src/dev/workflow-preview.tsx", previewStyles);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);

  await openPastryBenchRecipeForm(page);
  const author = page.getByRole("form", {
    name: "Pie pastry bench deformable recipe",
    exact: true,
  });
  await author.screenshot({ path: "pastry-bench-author.png" });
  await author
    .getByRole("button", { name: "Prepare pastry bench", exact: true })
    .click();

  const station = page.getByRole("region", {
    name: "Accepted pastry bench deformable state",
    exact: true,
  });
  await station.waitFor({ state: "visible", timeout: 30000 });
  await page
    .locator(
      '[data-pastry-vertices="81"][data-pastry-triangles="128"][data-pastry-dough-vertices="75"][data-pastry-dough-triangles="128"]',
    )
    .waitFor({ timeout: 120000 });

  await station
    .getByRole("button", { name: "3D dough block", exact: true })
    .click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "pastry-bench-dough-block.png" });

  await station
    .getByRole("button", { name: "12 cm tin cavity", exact: true })
    .click();
  await page.screenshot({ path: "pastry-bench-tin-cavity.png" });

  await station
    .getByRole("button", { name: "Overhead sheet", exact: true })
    .click();
  await page.screenshot({ path: "pastry-bench-overhead.png" });

  await station
    .getByRole("button", { name: "Bench view", exact: true })
    .click();

  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 360000 });

  await station
    .getByRole("button", { name: "3D dough block", exact: true })
    .click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "pastry-bench-dough-block-pressed.png" });

  await station
    .getByRole("button", { name: "Maruzen oven", exact: true })
    .click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: "pastry-bench-oven-bake.png" });

  const nominalStation = await readStationState(station);
  if (
    nominalStation.phase !== "oven-bake" ||
    nominalStation.vertices !== 81 ||
    nominalStation.triangles !== 128 ||
    nominalStation.doughVertices !== 75 ||
    nominalStation.doughTriangles !== 128 ||
    nominalStation.doughHeightMm > 24.5 ||
    nominalStation.doughHeightMm < 15.0 ||
    nominalStation.doughSpanMm < 78.0 ||
    nominalStation.drapeMm < 15 ||
    nominalStation.sealPct < 99 ||
    nominalStation.ovenC < 195 ||
    nominalStation.browningPct < 88 ||
    nominalStation.puffLiftMm < 4.5
  ) {
    throw new Error(
      `Unexpected nominal pastry bench + Maruzen oven state: ${JSON.stringify(nominalStation)}`,
    );
  }

  await page.getByRole("button", { name: "Results", exact: true }).click();
  const details = page.getByRole("complementary", {
    name: "Factory details",
    exact: true,
  });
  await details.waitFor({ state: "visible", timeout: 15000 });
  const nominalResultsText = (await details.textContent()) ?? "";
  if (
    !nominalResultsText.includes("75 vertices · 128 boundary triangles") ||
    !nominalResultsText.includes("81 vertices · 128 triangles") ||
    !nominalResultsText.includes("100.0%") ||
    !nominalResultsText.includes("Maruzen MBCO-4ME convection bake")
  ) {
    throw new Error(
      `Missing 3D/2D flexcomp topology, crimp seal, or Maruzen oven bake in results: ${nominalResultsText}`,
    );
  }
  await page.screenshot({ path: "pastry-bench-nominal-results.png" });

  // Switch to Scenario drawer and run the unfloured bench fault + flour recovery check
  await page.getByRole("button", { name: "Scenario", exact: true }).click();
  await chooseOption(page, details.getByLabel("Savoury pie variety"), {
    value: "beef-and-carotte",
  });
  await chooseOption(page, details.getByLabel("Shortcrust target thickness"), {
    value: "3.5",
  });
  await chooseOption(page, details.getByLabel("Puff-pastry rim crimp force"), {
    value: "52",
  });
  await chooseOption(page, details.getByLabel("Process check"), {
    value: "unfloured-bench",
  });
  await details
    .getByRole("button", { name: "Run MuJoCo 4.0.0 flexcomp", exact: true })
    .click();

  await page
    .locator('[data-pastry-fault="pastry-bench-unfloured"]')
    .waitFor({ state: "visible", timeout: 360000 });
  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 360000 });
  await page.screenshot({ path: "pastry-bench-unfloured-recovery.png" });

  await page.getByRole("button", { name: "Results", exact: true }).click();
  const faultResultsText = (await details.textContent()) ?? "";
  if (
    !faultResultsText.includes("Unfloured attempt drape") ||
    !faultResultsText.includes("rejected by 14 mm gate") ||
    !faultResultsText.includes("Recovered floured drape")
  ) {
    throw new Error(
      `Missing unfloured fault rejection & recovery evidence: ${faultResultsText}`,
    );
  }
  const recoveredStation = await readStationState(station);
  const factoryStationsCheck = await page.evaluate(verifyPieFactoryStations);
  const faultBannerText = await page
    .locator('[data-pastry-fault="pastry-bench-unfloured"]')
    .textContent();
  const agentRuns = await agentReadsOneRun(page);

  return {
    result: "passed",
    hasWebGL: true,
    nominalStation,
    recoveredStation,
    factoryStationsCheck,
    faultBannerText,
    agentRuns,
  };
}

// Refactor 18, step 8 (F20): before this step a failed run of a new recipe
// left the run of the last recipe on the page, and the agent read the new
// recipe with the telemetry of the old run. The page starts the worker of
// the second run and its boot fails, as a worker that cannot start would.
async function agentReadsOneRun(page) {
  await page.reload();
  await page.evaluate(failEngineBoots);
  await page.evaluate(mountObservedSimulator);
  await openPastryBenchRecipeForm(page);
  await page
    .getByRole("form", {
      name: "Pie pastry bench deformable recipe",
      exact: true,
    })
    .getByRole("button", { name: "Prepare pastry bench", exact: true })
    .click();
  await page
    .getByLabel("Execution status", { exact: true })
    .filter({ hasText: "completed" })
    .waitFor({ timeout: 360000 });
  const first = await page.evaluate(observePastryBench);
  if (first.status !== "completed" || first.sections.length !== 3)
    throw new Error(`The first run is not complete: ${JSON.stringify(first)}`);
  await page.evaluate(armEngineBootFault);
  const refused = await page.evaluate(agentPastryCommand, {
    name: "configure_pastry_bench",
    pieType: "beef-and-carotte",
  });
  const failed = await page.evaluate(observePastryBench);
  if (
    refused.kind !== "rejected" ||
    failed.pie !== "beef-and-carotte" ||
    failed.status !== "failed" ||
    failed.error === null ||
    failed.sections.length !== 1
  )
    throw new Error(
      `The agent read a recipe with another run: ${JSON.stringify({ refused, failed })}`,
    );
  const rerun = await page.evaluate(agentPastryCommand, {
    name: "prepare_pastry_bench",
  });
  const second = await page.evaluate(observePastryBench);
  if (
    rerun.kind !== "completed" ||
    second.pie !== "beef-and-carotte" ||
    second.status !== "completed" ||
    second.sections.length !== 3
  )
    throw new Error(
      `The rerun of the new recipe did not complete: ${JSON.stringify(second)}`,
    );
  await page.screenshot({ path: "pastry-bench-agent-rerun.png" });
  return { first, refused, failed, second };
}

/** The simulator with an Organisation, and the page on screen for the agent. */
async function mountObservedSimulator() {
  const { sourceUrl } = await import("/source-url.js");
  const { default: React } = await import("/@id/react");
  const { default: ReactDOM } = await import("/@id/react-dom/client");
  const observation = sourceUrl(
    "foundation/ui/features/surface-observation.ts",
  );
  // The router must be the module that the observation imports: the dev
  // server gives "/@id/react-router" another module address.
  const transformed = await (await fetch(observation)).text();
  const router = /from "([^"]*\/react-router\.js[^"]*)"/u.exec(transformed);
  if (router === null) throw new Error("The observation imports no router.");
  const { MemoryRouter } = await import(router[1]);
  const { default: WorkflowSimulatorRoute } = await import(
    sourceUrl("areas/kitchen/ui/features/workflow-simulator/route.tsx")
  );
  const { useSurfaceOnScreen } = await import(observation);
  function ScreenFollower() {
    useSurfaceOnScreen();
    return null;
  }
  async function refuseMutation() {
    throw new Error("This journey must not save.");
  }
  ReactDOM.createRoot(document.getElementById("root")).render(
    React.createElement(
      MemoryRouter,
      { initialEntries: ["/portal/preview/bakery/workflow-simulator"] },
      React.createElement(ScreenFollower),
      React.createElement(WorkflowSimulatorRoute, {
        connection: {
          kind: "workspace",
          organisationId: "pastry-agent",
          canManage: true,
          mutate: refuseMutation,
        },
      }),
    ),
  );
}

/** What the agent reads of the pastry bench page. */
async function observePastryBench() {
  const { sourceUrl } = await import("/source-url.js");
  const { captureSurfaceObservation } = await import(
    sourceUrl("foundation/ui/features/surface-observation.ts")
  );
  const observation = captureSurfaceObservation("pastry-agent");
  if (observation === null) throw new Error("No page is on screen.");
  const facts = new Map();
  for (const section of observation.view)
    for (const fact of section.facts ?? []) facts.set(fact.label, fact.value);
  return {
    surfaceSessionId: observation.instance.surfaceSessionId,
    pie: facts.get("Pie variety") ?? null,
    status: facts.get("Execution status") ?? null,
    error: facts.get("Error") ?? null,
    sections: observation.view.map((section) => section.title),
  };
}

/** A command of the agent on the page on screen, as the chat sends it. */
async function agentPastryCommand(command) {
  const { sourceUrl } = await import("/source-url.js");
  const { captureSurfaceObservation, runPageCommand } = await import(
    sourceUrl("foundation/ui/features/surface-observation.ts")
  );
  const observation = captureSurfaceObservation("pastry-agent");
  const result = await runPageCommand("pastry-agent", {
    kind: "page_command",
    schemaVersion: 1,
    surface: "workflow-simulator",
    target: { surfaceSessionId: observation.instance.surfaceSessionId },
    command,
    agentLabel: "Sous Chef",
  });
  return { kind: result.kind, message: result.message ?? null };
}

/** The page fails the boot of an engine worker when the fault is armed. */
function failEngineBoots() {
  const fault = { armed: false, failed: 0 };
  window.engineBootFault = fault;
  const Original = window.Worker;
  window.Worker = class FaultyBootWorker extends Original {
    postMessage(message, transfer) {
      if (fault.armed && message?.request?.kind === "boot") {
        fault.armed = false;
        fault.failed += 1;
        this.dispatchEvent(
          new ErrorEvent("error", { message: "Injected engine boot fault" }),
        );
        return;
      }
      super.postMessage(message, transfer);
    }
  };
}
function armEngineBootFault() {
  window.engineBootFault.armed = true;
}

async function verifyPieFactoryStations() {
  const { sourceUrl } = await import("/source-url.js");
  const [
    { compilePieRecipe, pieRecipeInput },
    { PIE_STATIONS, factoryStationsForScenario, isPieScenario },
    { MORNING_SHIFT_STATIONS, synchronizeMorningShiftAppliances },
    { FactoryStations },
  ] = await Promise.all([
    import("/@id/@kiji-kinetics/production-simulation/recipes/bakery/pie"),
    import(
      sourceUrl("areas/kitchen/ui/features/production-run/factory-places.ts")
    ),
    import(
      sourceUrl(
        "areas/kitchen/ui/features/production-run/morning-shift-appliances.ts",
      )
    ),
    import(
      sourceUrl(
        "areas/kitchen/ui/features/workflow-simulator/spatial/factory-stations.ts",
      )
    ),
  ]);

  const compiled = await compilePieRecipe(
    pieRecipeInput({
      pies: ["steak-and-pepper"],
      piesPerType: 3,
      stage: "assembly",
    }),
  );
  if (!compiled.ok) {
    throw new Error(`Pie recipe compilation failed: ${compiled.error.code}`);
  }
  const scenario = compiled.value;
  if (!isPieScenario(scenario)) {
    throw new Error("Expected isPieScenario(scenario) to be true");
  }
  const resolvedStations = factoryStationsForScenario(scenario);
  if (resolvedStations !== PIE_STATIONS) {
    throw new Error(
      "Expected factoryStationsForScenario to return PIE_STATIONS",
    );
  }
  const morningOven = MORNING_SHIFT_STATIONS.find(
    (s) => s.id === "station-oven",
  );
  if (!morningOven || !morningOven.stores.includes("oven-pie-trays")) {
    throw new Error(
      "Expected MORNING_SHIFT_STATIONS station-oven to include oven-pie-trays",
    );
  }

  const factory = new FactoryStations(PIE_STATIONS);
  await factory.load(new AbortController().signal);

  const makeBakeLogistics = (timeUs) => ({
    kind: "available",
    tasks: [
      {
        id: "steak-and-pepper-pies#0/bake-pies",
        kind: "executing",
        subject: {
          kind: "workflow",
          instance: "steak-and-pepper-pies#0",
          key: "bake-pies",
        },
        startedAt: 0,
        completesAt: 2_100_000_000,
      },
    ],
    stores: [],
    resources: [],
  });

  const sampleAt = (fraction) => {
    const timeUs = Math.round(2_100_000_000 * fraction);
    const appliances = synchronizeMorningShiftAppliances(
      scenario,
      makeBakeLogistics(timeUs),
      timeUs,
      null,
    );
    factory.update(
      [{ id: "oven-pie-trays", capacity: 3, occupants: ["pie-tray-a"] }],
      [],
      appliances,
    );
    const tray = factory.root.getObjectByName("pie-tray-a");
    if (!tray) {
      throw new Error(`Missing pie-tray-a in FactoryStations at ${fraction}`);
    }
    const ovenApp = appliances.find((a) => a.appliance === "maruzen-mbco-4me");
    return {
      puffLiftMm: tray.userData.puffLiftMm,
      browningPct: tray.userData.browningPct,
      vertexCount: tray.userData.vertexCount,
      triangleCount: tray.userData.triangleCount,
      ovenTempC: ovenApp?.temperatureC ?? 0,
    };
  };

  const earlyBake = sampleAt(0.1);
  const midBake = sampleAt(0.55);
  const lateBake = sampleAt(1.0);
  factory.dispose();

  if (
    earlyBake.vertexCount !== 81 ||
    earlyBake.triangleCount !== 128 ||
    !(earlyBake.puffLiftMm < midBake.puffLiftMm) ||
    !(midBake.puffLiftMm < lateBake.puffLiftMm) ||
    !(earlyBake.browningPct < midBake.browningPct) ||
    !(midBake.browningPct < lateBake.browningPct) ||
    lateBake.puffLiftMm < 5.5 ||
    lateBake.browningPct < 90
  ) {
    throw new Error(
      `Expected monotonic progressive deformable puff lift & browning in FactoryStations: ${JSON.stringify({ earlyBake, midBake, lateBake })}`,
    );
  }

  return {
    stationsCount: PIE_STATIONS.length,
    earlyBake,
    midBake,
    lateBake,
  };
}

async function readStationState(station) {
  return {
    phase: await station.getAttribute("data-pastry-phase"),
    vertices: Number(await station.getAttribute("data-pastry-vertices")),
    triangles: Number(await station.getAttribute("data-pastry-triangles")),
    doughVertices: Number(
      await station.getAttribute("data-pastry-dough-vertices"),
    ),
    doughTriangles: Number(
      await station.getAttribute("data-pastry-dough-triangles"),
    ),
    doughHeightMm: Number(
      await station.getAttribute("data-pastry-dough-height-mm"),
    ),
    doughSpanMm: Number(
      await station.getAttribute("data-pastry-dough-span-mm"),
    ),
    drapeMm: Number(await station.getAttribute("data-pastry-drape-mm")),
    sealPct: Number(await station.getAttribute("data-pastry-seal-pct")),
    ovenC: Number(await station.getAttribute("data-pastry-oven-c")),
    browningPct: Number(await station.getAttribute("data-pastry-browning-pct")),
    puffLiftMm: Number(await station.getAttribute("data-pastry-puff-lift-mm")),
  };
}

async function openPastryBenchRecipeForm(page) {
  const form = page.getByRole("form", {
    name: "Pie pastry bench deformable recipe",
    exact: true,
  });
  if (await form.isVisible()) return;
  const pastryButton = page
    .getByRole("button", {
      name: /^Pie pastry/i,
    })
    .first();
  if (!(await pastryButton.isVisible())) {
    const workflowButton = page.getByRole("button", {
      name: "Workflow",
      exact: true,
    });
    await workflowButton.waitFor({ state: "visible", timeout: 15000 });
    await workflowButton.click();
  }
  await pastryButton.waitFor({ state: "visible", timeout: 15000 });
  await pastryButton.scrollIntoViewIfNeeded();
  await pastryButton.click();
  await form.waitFor({ state: "visible", timeout: 15000 });
}

async function openWorkspace(page) {
  await page.reload();
  await page.evaluate(mountWorkflowSimulator, { kind: "standalone" });
}

verifyPastryBenchBrowser;
