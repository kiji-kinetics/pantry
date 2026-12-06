async function verifyOvenAuthoringBrowser(page) {
  const fixtureUrl =
    new URL(page.url()).searchParams.get("fixture") ?? "http://127.0.0.1:5197";
  const fixture = await (
    await page.request.get(`${fixtureUrl}/fixture.json`)
  ).json();
  globalThis.ovenAuthorFixture = fixtureUrl;
  await page.route("**/src/dev/workflow-preview.tsx*", serveAuthorStyles);
  await page.route(
    "**/v1/control/organisations/oven-authoring-acceptance/commerce/**",
    forwardAuthorRequest,
  );
  await mountAuthorPage(page, fixture.organisationId);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAuthorProcedure(page);
  await openAuthorProduction(page);
  await editInputs(page);
  await chooseOption(
    page,
    page.getByRole("combobox", { name: "Production route", exact: true }),
    { value: "oven-rack" },
  );
  const author = page.getByRole("region", {
    name: "Author persistent oven route",
    exact: true,
  });
  await author
    .getByRole("textbox", { name: "Oven route name", exact: true })
    .fill("Shared native oven route");
  await author
    .getByRole("textbox", { name: "Oven route note", exact: true })
    .fill("Baker 2 waits for batch A to reach the oven rack.");
  // A task cannot wait for its own downstream loading operation.
  await author
    .getByText("Additional task prerequisites (0)", { exact: true })
    .click();
  await author.getByLabel("A · Load oven", { exact: true }).check();
  await author
    .getByRole("button", { name: "Review oven route", exact: true })
    .click();
  await author
    .getByRole("status")
    .filter({ hasText: "must not form a cycle" })
    .waitFor();
  if (
    await author
      .getByRole("button", { name: "Save oven scenario copy", exact: true })
      .isEnabled()
  )
    throw new Error("A cyclic definition can be saved.");
  await author.getByLabel("A · Load oven", { exact: true }).uncheck();
  await chooseOption(
    page,
    author.getByRole("combobox", {
      name: "Oven route manual task",
      exact: true,
    }),
    { value: "batch:B:process:stage" },
  );
  await chooseOption(
    page,
    author.getByRole("combobox", { name: "Assigned baker", exact: true }),
    { value: "2" },
  );
  await author
    .getByLabel("Earliest task start (s · after 06:00)", { exact: true })
    .fill("150");
  await author.getByLabel("A · Place on oven rack", { exact: true }).check();
  await author
    .getByText("Additional task prerequisites (1)", { exact: true })
    .click();
  await author
    .getByRole("button", { name: "Review oven route", exact: true })
    .click();
  await author
    .getByRole("status")
    .filter({ hasText: "Route reviewed" })
    .waitFor({ timeout: 120000 });
  const id = await author
    .getByLabel("Oven scenario ID", { exact: true })
    .textContent();
  await author
    .getByRole("button", { name: "Save oven scenario copy", exact: true })
    .click();
  await author
    .getByRole("status")
    .filter({ hasText: "Saved and verified" })
    .waitFor();
  await author
    .getByRole("status")
    .filter({ hasText: "Saved and verified" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: "shared-oven-authoring.png", fullPage: true });

  await mountAuthorPage(page, fixture.organisationId);
  await openAuthorProduction(page);
  await editInputs(page);
  await page
    .getByRole("region", {
      name: "Find a saved production scenario",
      exact: true,
    })
    .getByRole("button", { name: "Open Shared native oven route", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start production", exact: true })
    .click();
  await waitForRunState(page, runCompleted);
  const pending = downloadFactorySave(page);
  const finalPath = `${globalThis.bakeryEvidence}/authored-oven-run.json`;
  await (await pending).saveAs(finalPath);
  await page.screenshot({ path: "shared-oven-completed.png", fullPage: true });
  const storage = await (
    await page.request.get(`${fixtureUrl}/evidence.json`)
  ).json();
  const result = await page.evaluate(inspectAuthorResult, {
    finalPath,
    storage,
    id,
  });
  const scenarioCopy = await verifyScenarioCopy(
    page,
    fixtureUrl,
    fixture.organisationId,
  );
  return {
    result: "passed",
    ...result,
    scenarioCopy,
    cycleRefused: true,
    realStorageReads: storage.reads,
    finalPath,
  };
}

// Refactor 18, step 6: a production scenario copy saves and opens through the
// session's typed actions. The journey holds the save, edits the draft during
// it, and checks that the edit stays and is reported as newer. The copy then
// opens with the draft it saved.
async function verifyScenarioCopy(page, fixtureUrl, organisationId) {
  const name = "Step 6 scenario copy";
  await mountAuthorPage(page, organisationId);
  // A scenario copy saves from a loaded procedure.
  await loadAuthorProcedure(page);
  await openAuthorProduction(page);
  await editInputs(page);
  const robot = (batch) =>
    page
      .getByRole("group", { name: `Batch ${batch} · tray 1` })
      .getByRole("checkbox", { name: "Use Robot cold transfer" });
  const notice = page.locator(".production-panel .production-notice").first();
  const saveRegion = page.getByRole("region", {
    name: "Save or open workspace scenario",
    exact: true,
  });
  // The saved draft differs from the default in tray A1. A name edit clears
  // the preview, so the name comes first.
  await saveRegion.getByLabel("Scenario name", { exact: true }).fill(name);
  await robot("A").click();
  const savedA = await robot("A").isChecked();
  await page
    .getByRole("button", { name: "Preview scenario", exact: true })
    .click();
  await page.getByText("Valid preview:", { exact: false }).waitFor();

  let release = null;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let requests = 0;
  const pattern = "**/commerce/bakery/production-scenario";
  await page.route(pattern, async (route) => {
    requests++;
    await held;
    await forwardAuthorRequest(route);
  });
  await saveRegion
    .getByRole("button", { name: "Save scenario copy", exact: true })
    .click();
  for (let wait = 0; requests === 0; wait++) {
    if (wait > 400) throw new Error("The scenario save did not start.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const during = {
    saving: await saveRegion
      .getByRole("button", { name: "Saving…", exact: true })
      .isVisible(),
    previewEnabled: await page
      .getByRole("button", { name: "Preview scenario", exact: true })
      .isEnabled(),
  };
  if (!during.saving || during.previewEnabled)
    throw new Error(`A save must hold the session: ${JSON.stringify(during)}`);
  // A draft edit during the save.
  await robot("B").click();
  const editedB = await robot("B").isChecked();
  release();
  await notice
    .filter({ hasText: "Current draft has newer changes." })
    .waitFor({ timeout: 30000 });
  await page.unroute(pattern);
  const afterSave = {
    notice: await notice.innerText(),
    saveLabel: await saveRegion
      .getByRole("button", { name: "Save scenario copy", exact: true })
      .isVisible(),
    robotB: await robot("B").isChecked(),
  };
  await page.screenshot({
    path: `${globalThis.bakeryEvidence}/scenario-copy-saved.png`,
  });
  if (!afterSave.saveLabel || afterSave.robotB !== editedB)
    throw new Error(
      `The save must end and keep the newer draft: ${JSON.stringify(afterSave)}`,
    );

  // The copy opens with the draft that it saved.
  await mountAuthorPage(page, organisationId);
  await openAuthorProduction(page);
  await editInputs(page);
  await page
    .getByRole("region", {
      name: "Find a saved production scenario",
      exact: true,
    })
    .getByRole("button", { name: `Open ${name}`, exact: true })
    .click();
  await notice.filter({ hasText: `Opened “${name}”` }).waitFor();
  const opened = {
    robotA: await robot("A").isChecked(),
    robotB: await robot("B").isChecked(),
    name: await saveRegion
      .getByLabel("Scenario name", { exact: true })
      .inputValue(),
    saveEnabled: await saveRegion
      .getByRole("button", { name: "Save scenario copy", exact: true })
      .isEnabled(),
  };
  await page.screenshot({
    path: `${globalThis.bakeryEvidence}/scenario-copy-opened.png`,
  });
  if (
    opened.robotA !== savedA ||
    opened.robotB === editedB ||
    opened.name !== name ||
    opened.saveEnabled
  )
    throw new Error(
      `The copy must open with its saved draft: ${JSON.stringify(opened)}`,
    );
  const storage = await (
    await page.request.get(`${fixtureUrl}/evidence.json`)
  ).json();
  const copies = storage.writes.filter((write) => write.name === name);
  if (copies.length !== 1)
    throw new Error("The UI must create exactly one scenario copy.");
  return { during, afterSave, opened, scenarioId: copies[0].id };
}
// Loads the fixture's saved Financier procedure.
async function loadAuthorProcedure(page) {
  await openScenarios(page);
  await page
    .getByRole("region", { name: "Find a saved procedure", exact: true })
    .getByRole("button", {
      name: "Open Financier finishing · assumed timings",
      exact: true,
    })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Procedure loaded" })
    .waitFor();
}
// Reloads the preview and mounts the workspace on the fixture's Organisation.
async function mountAuthorPage(page, organisationId) {
  await page.reload();
  await page.addScriptTag({
    content: `${authorMutation.toString()}\nwindow.ovenAuthorMutation = authorMutation;`,
  });
  await page.evaluate(mountAuthorWorkspace, organisationId);
}
async function serveAuthorStyles(route) {
  await route.fulfill({
    contentType: "application/javascript",
    body: `import "${checkoutUrl("surfaces/portal/ui/styles.css")}";`,
  });
}
async function forwardAuthorRequest(route) {
  const path = new URL(route.request().url()).pathname;
  const response = await route.fetch({
    url: `${globalThis.ovenAuthorFixture}${path}`,
  });
  await route.fulfill({ response });
}
async function mountAuthorWorkspace(organisationId) {
  const { sourceUrl } = await import("/source-url.js");
  const { default: React } = await import("/@id/react");
  const { default: ReactDOM } = await import("/@id/react-dom/client");
  const { MemoryRouter } = await import("/@id/react-router");
  const { default: WorkflowSimulatorRoute } = await import(
    sourceUrl("areas/kitchen/ui/features/workflow-simulator/route.tsx")
  );
  document.getElementById("root").remove();
  const host = document.createElement("div");
  document.body.append(host);
  ReactDOM.createRoot(host).render(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(WorkflowSimulatorRoute, {
        connection: {
          kind: "workspace",
          organisationId,
          canManage: true,
          mutate: window.ovenAuthorMutation,
        },
      }),
    ),
  );
}
// Installed separately so the fixture uses a standalone transport function.
async function authorMutation(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(result));
  return result;
}
async function openAuthorProduction(page) {
  await openMultiBatchProduction(page);
  await page
    .getByRole("button", { name: "Edit scenario", exact: true })
    .waitFor();
}
async function inspectAuthorResult({ finalPath, storage, id }) {
  const { parseProductionScenario } =
    await import("/@id/@kiji-kinetics/bakery-model/bakery-production-scenario");
  if (storage.writes.length !== 1)
    throw new Error("The UI must create exactly one immutable scenario.");
  const definition = parseProductionScenario(storage.writes[0]);
  if (definition?.route !== "oven-rack" || definition.id !== id)
    throw new Error("The saved oven route is invalid.");
  const saved = await (await fetch(`/@fs/${finalPath}`)).json();
  const run = saved.document.state;
  if (
    run.status.kind !== "completed" ||
    saved.document.bundle.id !== definition.executionBundleId
  )
    throw new Error(
      "The authored run did not finish on its pinned execution build.",
    );
  let native = null;
  let staged = null;
  let worker = null;
  for (const task of run.tasks) {
    if (task.id === "batch-A#0/oven-rack") native = task;
    if (task.id === "batch-B#0/stage") staged = task;
  }
  for (const event of run.events)
    if (event.kind === "worker-assigned" && event.task === "batch-B#0/stage")
      worker = event.worker;
  if (
    native?.kind !== "completed" ||
    staged?.kind !== "completed" ||
    staged.startedAt < native.completedAt ||
    staged.startedAt < 150_000_000 ||
    worker !== "human-2"
  )
    throw new Error(
      "The authored native dependency or earliest start was lost.",
    );
  if (
    definition.cell.fixture !== "persistent-oven-rack/1" ||
    definition.assignments.length !== 0 ||
    definition.settings.ovenTrays !== 1 ||
    definition.settings.traysPerBatch !== 1
  )
    throw new Error("The authored fixture does not match the one-tray route.");
  return {
    scenarioId: id,
    executionBundleId: definition.executionBundleId,
    simulatedSeconds: run.position.time / 1_000_000,
    nativeDependency: {
      completedAt: native.completedAt,
      startedAt: staged.startedAt,
      worker,
    },
    definition,
    artifactCount: saved.artifacts.length,
  };
}
