async function verifyApplianceReportBrowser(page) {
  const fixture = new URL(page.url()).href;
  await page.setViewportSize({ width: 1440, height: 1000 });

  function fail(message, detail) {
    throw new Error(`${message}: ${JSON.stringify(detail)}`);
  }

  await page.goto(fixture);
  await openMultiBatchProduction(page);
  await showProductionCatalog(page);
  const picker = page.getByLabel(
    /^Open recipe, oven route or saved production run/,
  );
  await picker.waitFor({ timeout: 30000 });
  const financierJson = await page.evaluate(buildFinancierRecipePayload);
  await picker.setInputFiles({
    name: "financier-step-15b.json",
    mimeType: "application/json",
    buffer: Buffer.from(financierJson),
  });

  const workspace = page.getByRole("region", {
    name: "Persistent production",
  });
  await workspace
    .getByRole("button", { name: "Start production", exact: true })
    .click();

  const statusOutput = workspace.getByLabel("Execution status", {
    exact: true,
  });
  const inspectionsHandled = [];
  for (let turn = 0; turn < 24; turn++) {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[aria-label="Execution status"]');
        const text = el?.textContent?.trim() ?? "";
        return (
          text === "completed" ||
          text === "awaiting-inspection" ||
          text === "blocked" ||
          text === "failed"
        );
      },
      { timeout: 120000 },
    );
    const status = (await statusOutput.textContent()).trim();
    if (status === "completed") break;
    if (status === "advancing") continue;
    if (status !== "awaiting-inspection") {
      fail("Financier run stopped unexpectedly", status);
    }
    await openFactoryPanel(page, "Inspector");
    const row = page.locator('[data-inspection-state="pending"]').first();
    await row.waitFor({ timeout: 15000 });
    const taskId = await row.getAttribute("data-inspection-task");
    await page
      .getByLabel("Inspection observation", { exact: true })
      .fill("Operator inspection passed for step 15B verification.");
    await row.getByRole("button", { name: "Accept", exact: true }).click();
    await page
      .locator(
        `[data-inspection-task="${taskId}"][data-inspection-state="pending"]`,
      )
      .waitFor({ state: "detached", timeout: 15000 });
    inspectionsHandled.push(taskId);
  }
  const finalStatus = (await statusOutput.textContent()).trim();
  if (finalStatus !== "completed") {
    fail("Financier run did not complete", { finalStatus, inspectionsHandled });
  }

  await openFactoryPanel(page, "Results");
  const reportSection = page.getByRole("region", {
    name: "Appliance physics report",
    exact: true,
  });
  await reportSection.waitFor({ timeout: 30000 });
  await page
    .locator(
      '[aria-label="Appliance physics report"][data-appliance-report-state="ready"]',
    )
    .waitFor({ timeout: 180000 });

  const checkCount = Number(
    await reportSection
      .locator("[data-appliance-checks]")
      .getAttribute("data-appliance-checks"),
  );
  const applianceCount = Number(
    await reportSection
      .locator("[data-appliance-count]")
      .getAttribute("data-appliance-count"),
  );
  const atRiskCount = Number(
    await reportSection
      .locator("[data-appliance-at-risk]")
      .getAttribute("data-appliance-at-risk"),
  );
  if (checkCount < 20 || applianceCount < 5 || atRiskCount < 1) {
    fail("Unexpected Financier appliance report counts", {
      checkCount,
      applianceCount,
      atRiskCount,
    });
  }

  const hotspotTaskId = "load-hazelnut-b#0/bake";
  const calloutItem = reportSection.locator(
    `[data-at-risk-item="${hotspotTaskId}"]`,
  );
  if ((await calloutItem.count()) !== 1) {
    fail("Missing at-risk callout item for hotspot bake", hotspotTaskId);
  }
  const reportRow = reportSection.locator(
    `tr[data-appliance-task="${hotspotTaskId}"][data-appliance-check="at-risk"]`,
  );
  if ((await reportRow.count()) !== 1) {
    fail("Missing at-risk table row for hotspot bake", hotspotTaskId);
  }
  await page.screenshot({ path: "appliance-report-results.png" });

  await openFactoryPanel(page, "Logistics");
  const traceItem = page.locator(
    `[data-task-id="${hotspotTaskId}"][data-at-risk="true"]`,
  );
  if ((await traceItem.count()) !== 1) {
    fail("Activity trace item did not mark at-risk", hotspotTaskId);
  }
  if ((await traceItem.locator('[data-risk="at-risk"]').count()) !== 1) {
    fail("Activity trace item missing At risk badge", hotspotTaskId);
  }
  const logisticsRow = page.locator(
    `tr[data-task="${hotspotTaskId}"][data-kind="completed"][data-at-risk="true"]`,
  );
  if ((await logisticsRow.count()) !== 1) {
    fail("Logistics row did not preserve completed + at-risk", hotspotTaskId);
  }
  const logisticsBadge = logisticsRow.locator('[data-risk="at-risk"]');
  if ((await logisticsBadge.count()) !== 1) {
    fail("Logistics row missing At risk badge", hotspotTaskId);
  }
  await page.screenshot({ path: "appliance-report-logistics-at-risk.png" });

  await logisticsRow.locator("button").first().click();
  const selectedInspector = page
    .locator(`[data-selected-task="${hotspotTaskId}"][data-at-risk="true"]`)
    .first();
  await selectedInspector.waitFor({ timeout: 10000 });
  const inspectorRiskText = await selectedInspector
    .locator(`[data-task-at-risk="${hotspotTaskId}"]`)
    .textContent();
  if (!inspectorRiskText?.includes("Maillard")) {
    fail("Inspector missing Maillard hotspot explanation", inspectorRiskText);
  }

  await showFactoryWorkflow(page);
  const graphCard = page.locator(
    `[data-graph-task="${hotspotTaskId}"][data-kind="completed"][data-at-risk="true"]`,
  );
  await graphCard.waitFor({ timeout: 15000 });
  await page.screenshot({ path: "appliance-report-workflow-at-risk.png" });

  await workspace.locator(".production-timeline-toggle").click();
  const timelineRow = page.locator(
    `[data-timeline-task="${hotspotTaskId}"][data-kind="completed"][data-at-risk="true"]`,
  );
  await timelineRow.waitFor({ timeout: 15000 });

  const summaryAtRisk = Number(
    await workspace
      .locator(".factory-summary")
      .getAttribute("data-appliance-at-risk"),
  );
  if (summaryAtRisk !== atRiskCount) {
    fail("Summary pill at-risk count mismatch", { summaryAtRisk, atRiskCount });
  }

  return {
    result: "passed",
    financier: {
      inspectionsHandled,
      checkCount,
      applianceCount,
      atRiskCount,
      hotspotTaskId,
      inspectorRiskText,
      summaryAtRisk,
    },
  };
}

async function buildFinancierRecipePayload() {
  const { financierRecipeInput } =
    await import("/@id/@kiji-kinetics/production-simulation/recipes/bakery/financier");
  return JSON.stringify({
    kind: "financier-recipe",
    recipe: financierRecipeInput(2, 2, 15 * 60),
  });
}
