// Refactor 18, step 10 (F17): an undo entry of the Simulator page is data.
// Before this step an undo of an applied shift wrote the old scenario back
// whole: the draft revision went down, so a draft that the agent had read
// before looked current again, and the surface epoch stayed. The entries also
// stayed in the history after the page unmounted, where they did nothing.
// The journey edits Batches, applies it, undoes the run, and then mounts the
// page again.
//
// Review of Refactor 18 (2026-12-07): the history is one store of the tab,
// and a floor entry (an appliance move, a floor plan, a door, the customer
// demand) holds the data of the Organisation that made it. Before the fix
// the history stayed when another Organisation opened in the same tab: Undo
// and Redo there wrote the layout of the first Organisation into the saved
// layout of the second. The last step turns and moves the oven in one
// Organisation and then opens another one.
const pageUndoBase = globalThis.bakeryBase ?? "http://127.0.0.1:5188";

async function servePageUndoStyles(route) {
  await route.fulfill({
    contentType: "application/javascript",
    body: `import "${checkoutUrl("surfaces/portal/ui/styles.css")}"; import "${checkoutUrl("surfaces/portal/ui/workflow-demo.css")}";`,
  });
}

/** The oven of an Organisation: its saved pose and its place on the floor plan. */
function pageUndoOven(organisationId) {
  const raw = localStorage.getItem(
    `pantry:floor-plan-workspace:v2:${organisationId}`,
  );
  const saved = raw === null ? null : JSON.parse(raw);
  const envelope = document.querySelector(
    '.workflow-scene .spatial-check-envelope[data-envelope="bake"]',
  );
  return {
    pose: saved?.placements?.[saved.activePlan]?.bake ?? null,
    envelope:
      envelope === null
        ? null
        : ["x", "y", "width", "height"].map((name) =>
            Number(envelope.getAttribute(name)).toFixed(2),
          ),
  };
}

/**
 * The oven on the floor plan, with the plan open. The Floor plan button is a
 * toggle, and the page opens with the dock that the tab remembers. So the
 * journey reads the button's state: a plan that is still drawing (its
 * markers wait for their size) is open, and a second click would close it.
 */
async function showPageUndoFloorPlan(page) {
  const toggle = page.getByRole("button", { name: "Floor plan", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const oven = page.locator(
    '.workflow-scene [role="group"][aria-label="Equipment floor plan"] button[data-resource="bake"]',
  );
  await oven.waitFor();
  return oven;
}

/** The page of one Organisation leaves, and the page of another one opens. */
async function openPageUndoOrganisation(page, organisationId) {
  const play = page.getByRole("button", { name: "Play shift", exact: true });
  await page.evaluate(function unmount() {
    window.pageUndo.unmount();
  });
  await play.waitFor({ state: "detached" });
  await page.evaluate(function mount(organisation) {
    window.pageUndo.mount(organisation);
  }, organisationId);
  await play.waitFor({ timeout: 60000 });
  return showPageUndoFloorPlan(page);
}

function pageUndoContext(page) {
  return page.evaluate(async function read() {
    const context = await window.pageUndo.capture();
    return {
      revision: context.active.draft.revision,
      epoch: context.surfaceEpoch,
    };
  });
}

async function verifyPageUndoBrowser(page) {
  // The journey mounts its own connected page, so the preview entry only
  // loads the styles.
  await page.route("**/src/dev/workflow-preview.tsx", servePageUndoStyles, {
    times: 1,
  });
  await page.goto(`${pageUndoBase}/workflow-preview.html`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async function mountWorkspace() {
    const { sourceUrl } = await import("/source-url.js");
    const { default: React } = await import("/@id/react");
    const { default: ReactDOM } = await import("/@id/react-dom/client");
    const { MemoryRouter } = await import("/@id/react-router");
    const { default: WorkflowSimulatorRoute } = await import(
      sourceUrl("areas/kitchen/ui/features/workflow-simulator/route.tsx")
    );
    const { bakerySurfaceForOrganisation } = await import(
      sourceUrl("areas/kitchen/contract/ui/features/bakery-surface-registry.ts")
    );
    const originalFetch = window.fetch.bind(window);
    window.fetch = async function transport(input, init) {
      const url = new URL(
        typeof input === "string" ? input : input.url,
        location.origin,
      );
      if (url.pathname.endsWith("/bakery/runs"))
        return Response.json({ ok: true, snapshots: [], nextCursor: null });
      return originalFetch(input, init);
    };
    async function mutate() {
      throw new Error("This journey saves nothing");
    }
    // The Portal gives each Organisation its own page (the key).
    function element(organisationId) {
      return React.createElement(
        MemoryRouter,
        null,
        React.createElement(WorkflowSimulatorRoute, {
          key: organisationId,
          connection: {
            kind: "workspace",
            organisationId,
            canManage: true,
            mutate,
          },
        }),
      );
    }
    document.getElementById("root").remove();
    const host = document.createElement("div");
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    root.render(element("page-undo"));
    window.pageUndo = {
      async capture() {
        return (await bakerySurfaceForOrganisation("page-undo").capture())
          .context;
      },
      unmount() {
        root.render(null);
      },
      mount(organisationId = "page-undo") {
        root.render(element(organisationId));
      },
    };
  });
  const play = page.getByRole("button", { name: "Play shift", exact: true });
  await play.waitFor({ timeout: 60000 });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  if (await undo.isEnabled())
    throw new Error("Undo must start disabled on a clean page.");
  const start = await pageUndoContext(page);

  // 1. Edit Batches and apply it: the shift runs again.
  await openSimulatorInputs(page);
  const batches = page.locator("#workflow-field-batchCount");
  const batchesBefore = await batches.inputValue();
  const batchesEdited = String(Number(batchesBefore) + 1);
  await batches.fill(batchesEdited);
  const edited = await pageUndoContext(page);
  if (edited.revision <= start.revision)
    throw new Error("A draft edit must move the draft revision.");
  const finishBefore = await simulatorFinish(page);
  await page
    .getByRole("button", { name: "Apply changes", exact: true })
    .click();
  await page.waitForFunction(
    async function applied(revision) {
      const context = await window.pageUndo.capture();
      return context.active.draft.revision > revision;
    },
    edited.revision,
    { timeout: 60000 },
  );
  const applied = await pageUndoContext(page);
  const finishApplied = await simulatorFinish(page);
  if (finishApplied === finishBefore)
    throw new Error("Apply changes did not run the shift again.");

  // 2. Undo the run. The engine runs the kept inputs again.
  const undoTitle = await undo.getAttribute("title");
  await undo.click();
  await page.waitForFunction(
    async function restored(epoch) {
      const context = await window.pageUndo.capture();
      return context.surfaceEpoch > epoch;
    },
    applied.epoch,
    { timeout: 60000 },
  );
  const undone = await pageUndoContext(page);
  if (undone.revision <= applied.revision)
    throw new Error(
      `The undo moved the draft revision back: ${applied.revision} to ${undone.revision}.`,
    );
  await openSimulatorInputs(page);
  const batchesUndone = await batches.inputValue();
  if (batchesUndone !== batchesEdited)
    throw new Error(
      `The undo must show the draft of that time (${batchesEdited}), not ${batchesUndone}.`,
    );
  const finishUndone = await simulatorFinish(page);
  if (finishUndone !== finishBefore)
    throw new Error(
      `The undo must show the run before Apply: ${finishBefore}, not ${finishUndone}.`,
    );
  if (!(await undo.isEnabled()))
    throw new Error("The draft edit must stay in the history after the undo.");
  await page.screenshot({ path: "page-undo-undone.png" });

  // 3. The page unmounts and mounts again: its entries leave the history.
  await page.evaluate(function unmount() {
    window.pageUndo.unmount();
  });
  await play.waitFor({ state: "detached" });
  await page.evaluate(function mount() {
    window.pageUndo.mount();
  });
  await play.waitFor({ timeout: 60000 });
  const undoAfterMount = await undo.isEnabled();
  if (undoAfterMount)
    throw new Error(
      `The history kept entries of the unmounted page: ${await undo.getAttribute("title")}.`,
    );
  await page.screenshot({ path: "page-undo-remounted.png" });

  // 4. A person turns and moves the oven, and undoes the move. Then another
  // Organisation opens in the same tab.
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const oven = await showPageUndoFloorPlan(page);
  await oven.click();
  await oven.press("r");
  const marker = await oven.boundingBox();
  const grabX = marker.x + marker.width / 2;
  const grabY = marker.y + marker.height / 2;
  await page.mouse.move(grabX, grabY);
  await page.mouse.down();
  await page.mouse.move(grabX - 90, grabY + 60, { steps: 10 });
  await page.mouse.up();
  const moved = await page.evaluate(pageUndoOven, "page-undo");
  await undo.click();
  const first = await page.evaluate(pageUndoOven, "page-undo");
  if (
    first.pose === null ||
    JSON.stringify(first.pose) === JSON.stringify(moved.pose) ||
    !(await undo.isEnabled()) ||
    !(await redo.isEnabled())
  )
    throw new Error(
      `The first Organisation needs a turned oven, an undo and a redo: ${JSON.stringify({ moved, first })}`,
    );

  const otherOven = await openPageUndoOrganisation(page, "page-undo-other");
  const arrived = await page.evaluate(pageUndoOven, "page-undo-other");
  const offered = {
    undo: (await undo.isEnabled()) ? await undo.getAttribute("title") : null,
    redo: (await redo.isEnabled()) ? await redo.getAttribute("title") : null,
  };
  if (offered.undo !== null || offered.redo !== null)
    throw new Error(
      `Another Organisation is offered the edits of the first one: ${JSON.stringify(offered)}`,
    );
  // The shortcuts find no entry either: the oven stays where it is.
  await otherOven.click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+Shift+Z");
  const afterKeys = await page.evaluate(pageUndoOven, "page-undo-other");
  if (
    arrived.pose !== null ||
    afterKeys.pose !== null ||
    JSON.stringify(afterKeys.envelope) !== JSON.stringify(arrived.envelope)
  )
    throw new Error(
      `The second Organisation must keep its own layout: ${JSON.stringify({ arrived, afterKeys })}`,
    );
  // Its own edit is its own entry.
  await otherOven.press("r");
  const otherTurned = await page.evaluate(pageUndoOven, "page-undo-other");
  const otherUndo = await undo.getAttribute("title");
  await undo.click();
  const otherUndone = await page.evaluate(pageUndoOven, "page-undo-other");
  if (
    otherTurned.pose === null ||
    otherUndo !== "Undo: Rotate Baking" ||
    otherUndone.pose !== null ||
    JSON.stringify(otherUndone.envelope) !== JSON.stringify(arrived.envelope)
  )
    throw new Error(
      `The second Organisation undoes only its own edit: ${JSON.stringify({ otherTurned, otherUndo, otherUndone })}`,
    );
  await page.screenshot({ path: "page-undo-other-organisation.png" });

  // The first Organisation opens again with the layout that it saved.
  await openPageUndoOrganisation(page, "page-undo");
  const back = await page.evaluate(pageUndoOven, "page-undo");
  if (
    JSON.stringify(back) !== JSON.stringify(first) ||
    (await undo.isEnabled()) ||
    (await redo.isEnabled())
  )
    throw new Error(
      `The first Organisation must open with its saved layout and no entry of another one: ${JSON.stringify({ first, back })}`,
    );

  return {
    status: "passed",
    revisions: {
      start: start.revision,
      edited: edited.revision,
      applied: applied.revision,
      undone: undone.revision,
    },
    epochs: { applied: applied.epoch, undone: undone.epoch },
    finish: {
      before: finishBefore,
      applied: finishApplied,
      undone: finishUndone,
    },
    undoTitle,
    organisations: { first, arrived, otherTurned, otherUndone, back },
    checks: [
      "a draft edit and Apply each move the draft revision",
      "an undo of the run moves the draft revision on, not back",
      "the undo moves the surface epoch and shows the draft and the run of that time",
      "a page that mounts again finds no entry of the page before it",
      "another Organisation is offered no undo and no redo of the first one",
      "the shortcuts change no layout there, and its own edit is its own entry",
      "the first Organisation opens again with the layout that it saved",
    ],
  };
}
