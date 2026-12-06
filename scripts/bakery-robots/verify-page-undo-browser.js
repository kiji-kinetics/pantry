// Refactor 18, step 10 (F17): an undo entry of the Simulator page is data.
// Before this step an undo of an applied shift wrote the old scenario back
// whole: the draft revision went down, so a draft that the agent had read
// before looked current again, and the surface epoch stayed. The entries also
// stayed in the history after the page unmounted, where they did nothing.
// The journey edits Batches, applies it, undoes the run, and then mounts the
// page again.
const pageUndoBase = globalThis.bakeryBase ?? "http://127.0.0.1:5188";

async function servePageUndoStyles(route) {
  await route.fulfill({
    contentType: "application/javascript",
    body: `import "${checkoutUrl("surfaces/portal/ui/styles.css")}"; import "${checkoutUrl("surfaces/portal/ui/workflow-demo.css")}";`,
  });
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
    function element() {
      return React.createElement(
        MemoryRouter,
        null,
        React.createElement(WorkflowSimulatorRoute, {
          connection: {
            kind: "workspace",
            organisationId: "page-undo",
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
    root.render(element());
    window.pageUndo = {
      async capture() {
        return (await bakerySurfaceForOrganisation("page-undo").capture())
          .context;
      },
      unmount() {
        root.render(null);
      },
      mount() {
        root.render(element());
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
    checks: [
      "a draft edit and Apply each move the draft revision",
      "an undo of the run moves the draft revision on, not back",
      "the undo moves the surface epoch and shows the draft and the run of that time",
      "a page that mounts again finds no entry of the page before it",
    ],
  };
}
