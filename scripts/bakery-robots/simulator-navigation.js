async function waitForBakeryScene(page) {
  await page
    .locator("#workflow-toggle-workflow")
    .waitFor({ state: "attached", timeout: 60000 });
  await page.waitForFunction(bakerySceneLoaded, null, {
    polling: 250,
    timeout: 240000,
  });
}

function bakerySceneLoaded() {
  return !document.body.textContent.includes("Loading bakery assets…");
}

async function waitForProductionScene(page) {
  await page.waitForFunction(productionSceneLoaded, null, {
    polling: 250,
    timeout: 240000,
  });
}

function productionSceneLoaded() {
  const status = document
    .querySelector(".production-scene")
    ?.getAttribute("data-scene-status");
  return status === "ready" || status === "unavailable";
}

function checkoutUrl(path) {
  const evidence = globalThis.bakeryEvidence;
  return `/@fs${evidence.slice(0, evidence.lastIndexOf("/output/"))}/${path}`;
}

function portalSimulationSource() {
  return checkoutUrl("packages/production-simulation/src");
}

async function openWorkflowCatalog(page) {
  await waitForBakeryScene(page);
  const toggle = page.locator("#workflow-toggle-workflow");
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const dock = page.locator("#workflow-dock-workflow");
  await dock.waitFor();
  if (
    (await dock.locator('.production-menu-track[data-depth="1"]').count()) > 0
  )
    await dock.getByRole("button", { name: "← Back", exact: true }).click();
  return dock;
}

async function openWorkflowCard(page, name) {
  const dock = await openWorkflowCatalog(page);
  await dock.getByRole("button", { name }).click();
}

async function openRobotRehearsal(page) {
  await openRecordingViewer(page);
  await page.getByRole("button", { name: /^Multi-tray rehearsal/ }).click();
  await waitForProductionScene(page);
}

async function openMultiBatchProduction(page) {
  await openWorkflowCard(page, /^Financier batches with robot/);
  await waitForProductionScene(page);
}

async function openRecipeAuthors(page) {
  await openWorkflowCard(page, /^Café shift/);
}

async function showProductionCatalog(page) {
  await page
    .locator(".production-topbar .workflow-title-picker")
    .getByRole("button", { name: "Workflow", exact: true })
    .click();
}

async function editInputs(page) {
  await page
    .getByRole("navigation", { name: "Production workcell views" })
    .getByRole("button", { name: "Details", exact: true })
    .click();
  await page
    .locator(".production-panel")
    .getByRole("tab", { name: "Inputs", exact: true })
    .click();
}

async function openSimulatorInputs(page) {
  const dock = page.locator("#workflow-dock-inputs");
  if (await dock.isVisible()) return;
  const details = page.locator("#workflow-toggle-inspector");
  if ((await details.getAttribute("aria-expanded")) !== "true")
    await details.click();
  await page
    .locator("#workflow-dock-inspector")
    .getByRole("tab", { name: "Inputs", exact: true })
    .click();
  await dock.waitFor();
}

async function simulatorFinish(page) {
  await page.locator("#workflow-more").click();
  const menu = page.getByRole("menu", {
    name: "More simulator tools",
    exact: true,
  });
  const text = await menu.locator(".action-menu-heading").first().innerText();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  return text;
}

async function pressHiddenAlias(locator) {
  await locator.focus();
  await locator.press("Enter");
}

async function chooseMoreSimulatorTool(page, item) {
  await waitForBakeryScene(page);
  await page.locator("#workflow-more").click();
  await page
    .getByRole("menu", { name: "More simulator tools", exact: true })
    .getByRole("menuitem", { name: item, exact: true })
    .click();
}

async function openRecordingViewer(page) {
  await chooseMoreSimulatorTool(page, "Robot rehearsal");
  await page
    .getByRole("heading", { name: "Robot rehearsal", exact: true })
    .waitFor();
}

async function openScenarios(page) {
  await chooseMoreSimulatorTool(page, "Scenarios");
}

async function openComparison(page) {
  await chooseMoreSimulatorTool(page, "Compare");
}

async function backToExamples(page) {
  await pressHiddenAlias(
    page
      .getByRole("navigation", { name: "Production workcell views" })
      .getByRole("button", { name: "Back to examples", exact: true }),
  );
}

async function openFactoryPanel(page, name) {
  const pill = page
    .getByRole("group", { name: "Detail panels", exact: true })
    .getByRole("button", { name, exact: true });
  if ((await pill.getAttribute("aria-expanded")) !== "true") await pill.click();
}

function factoryScenesLoaded() {
  const panes = document.querySelectorAll(".factory-pane[data-scene]");
  for (const pane of panes)
    if (pane.getAttribute("data-scene") === "loading") return false;
  return true;
}

async function showFactoryWorkflow(page) {
  await page.waitForFunction(factoryScenesLoaded, null, {
    polling: 250,
    timeout: 240000,
  });
  const views = page.getByRole("group", { name: "Surface view", exact: true });
  const split = views.getByRole("button", { name: "Split", exact: true });
  if ((await split.count()) > 0) await split.click({ timeout: 120000 });
  else
    await views
      .getByRole("button", { name: "Workflow", exact: true })
      .click({ timeout: 120000 });
}

async function openDisclosure(details, summary) {
  if (!(await details.evaluate((element) => element.open)))
    await details.getByText(summary, { exact: true }).click();
}

async function openPhysicsDetails(page) {
  await openFactoryPanel(page, "Inspector");
  await openDisclosure(
    page.locator("details.factory-physics-details"),
    "Physics details",
  );
}

async function openFactoryHistory(page) {
  const history = page
    .locator(".factory-playback-actions")
    .getByRole("button", { name: "History", exact: true });
  if ((await history.getAttribute("aria-expanded")) !== "true")
    await history.click();
}

async function showFactoryTimeline(page) {
  const toggle = page.locator(".factory-playback .production-timeline-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
}

async function downloadFactorySave(page) {
  await openFactoryPanel(page, "Save");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download save file", exact: true })
    .click();
  return download;
}

async function backToRecipes(page) {
  const accept = (dialog) => dialog.accept();
  page.on("dialog", accept);
  try {
    await page
      .getByRole("button", { name: "Back to recipes", exact: true })
      .click();
  } finally {
    page.off("dialog", accept);
  }
}

async function openPhysicsEvidence(page) {
  const url = new URL(page.url());
  if (url.searchParams.has("evidence")) {
    await page.reload();
    return;
  }
  url.searchParams.set("evidence", "");
  await page.goto(url.href);
}

class WorkerFetchGate {
  count = 0;
  releaseWait = null;
  reached = null;
  constructor(blockAt) {
    this.blockAt = blockAt;
    this.blocked = new Promise(this.captureReached.bind(this));
  }
  captureReached(resolve) {
    this.reached = resolve;
  }
  captureRelease(resolve) {
    this.releaseWait = resolve;
  }
  async handle(route) {
    this.count++;
    if (this.count === this.blockAt) {
      const wait = new Promise(this.captureRelease.bind(this));
      this.reached();
      await wait;
    }
    try {
      await route.continue();
    } catch {}
  }
  release() {
    this.releaseWait();
  }
}

async function openRackRun(page, file) {
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await page
    .getByLabel("Open production run or native recording", { exact: true })
    .setInputFiles(file);
  await page
    .getByRole("button", { name: "Use saved production run", exact: true })
    .click();
  await page
    .locator(".production-panel .production-notice")
    .filter({ hasText: "Saved rehearsal reopened paused" })
    .waitFor();
}

async function saveRackRun(page, directory, name) {
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Save production run", exact: true })
    .click();
  const download = await pending;
  await download.saveAs(`${directory}/${name}.json`);
}

async function previewStyles(route) {
  await route.fulfill({
    contentType: "application/javascript",
    body: `import "${checkoutUrl("surfaces/portal/ui/styles.css")}";`,
  });
}

async function mountWorkflowSimulator(connection) {
  const { sourceUrl } = await import("/source-url.js");
  const { default: React } = await import("/@id/react");
  const { default: ReactDOM } = await import("/@id/react-dom/client");
  const { MemoryRouter } = await import("/@id/react-router");
  const { default: WorkflowSimulatorRoute } = await import(
    sourceUrl("areas/kitchen/ui/features/workflow-simulator/route.tsx")
  );
  ReactDOM.createRoot(document.getElementById("root")).render(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(WorkflowSimulatorRoute, {
        connection:
          connection.kind === "workspace"
            ? { ...connection, mutate: window.saveRecipeCopy }
            : connection,
      }),
    ),
  );
}

async function installRecipeMutation(page, save = saveRecipeCopy) {
  await page.addScriptTag({
    content: `${save.toString()}\nwindow.saveRecipeCopy = ${save.name};`,
  });
}

async function saveRecipeCopy(path, body) {
  if (path !== "/v1/control/organisations/oven-ui-acceptance/bakery/runs") {
    throw new Error("This journey must not mutate commerce.");
  }
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error("The shared run save did not return a receipt.");
  }
  return response.json();
}

function watchEngineWorkers() {
  const watch = { started: 0, ended: 0, dropped: 0, hang: null };
  globalThis.engineWorkerWatch = watch;
  const engines = new WeakSet();
  const Original = globalThis.Worker;
  globalThis.Worker = class WatchedWorker extends Original {
    constructor(url, options) {
      super(url, options);
      if (String(url).includes("/bakery-physics/executions/")) {
        engines.add(this);
        watch.started += 1;
      }
    }
    postMessage(message, transfer) {
      if (
        engines.has(this) &&
        watch.hang !== null &&
        message?.request?.kind === watch.hang
      ) {
        watch.hang = null;
        watch.dropped += 1;
        return;
      }
      super.postMessage(message, transfer);
    }
    terminate() {
      if (engines.delete(this)) watch.ended += 1;
      super.terminate();
    }
  };
}
