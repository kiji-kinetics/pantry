// Run after scripts/frontend-foundation/portal-fixture.js in the same CLI session.
async function portalJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const workspace = "/portal/cafe-browser-lab/main";
  const navigation = page.getByRole("navigation", {
    name: "Workspace pages",
    exact: true,
  });
  const status = page.locator(".commerce-action-status");
  const approvals = page.getByRole("list", {
    name: "Approvals needing a decision",
    exact: true,
  });
  const activity = page.getByRole("list", {
    name: "Recent activity",
    exact: true,
  });
  const path = () => page.evaluate(() => location.pathname);
  const fits = () => page.evaluate(() => globalThis.pageFits());
  const showsState = (label) =>
    status
      .locator(".action-state")
      .filter({ hasText: label })
      .waitFor({ timeout: 10_000 });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin}/portal?p21_auth=1&p21_provider=1`);
  await page.evaluate(() => {
    document.cookie =
      "pantry_csrf=csrf_frontend_foundation; path=/; SameSite=Lax";
  });
  const workspaceLink = page.locator(
    `.organisation-row-workspaces a[href="${workspace}"]`,
  );
  await workspaceLink.waitFor();
  const organisationHeadLinks = await page
    .locator(".organisation-row-head a")
    .count();
  await workspaceLink.click();
  await page
    .getByRole("heading", { level: 1, name: "Today", exact: true })
    .waitFor();
  const todayPath = await path();

  // An approval link, a browser that blocks the sign-in window, and a slow
  // read after the return. The change must still be approved and applied.
  const action = "action_plan21_step_up";
  const read = new RegExp(`/commerce/actions/${action}$`, "u");
  await page.goto(`${origin}${workspace}?commerceAction=${action}`);
  await status.getByRole("button", { name: "Approve and apply" }).waitFor();
  await page.evaluate(() => {
    globalThis.open = () => null;
  });
  let reads = 0;
  const slowFirstRead = async (route) => {
    reads += 1;
    if (reads === 1) await page.waitForTimeout(1_500);
    await route.fallback();
  };
  await page.route(read, slowFirstRead);
  await status.getByRole("button", { name: "Approve and apply" }).click();
  await showsState("Accepted");
  await page.unroute(read, slowFirstRead);
  const stepUpApplied =
    reads > 1 &&
    (await status.getByRole("button", { name: "Apply change" }).count()) === 0;

  // The person opens another organisation before the approval answers. That
  // page shows nothing of the action, and the action waits in its own
  // organisation, where one press applies it.
  const elsewhere = `${origin}${workspace}?commerceAction=action_plan21_elsewhere`;
  let release = () => {};
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const approval = /\/action_plan21_elsewhere\/approval$/u;
  const lateApproval = async (route) => {
    await held;
    await route.fallback();
  };
  await page.route(approval, lateApproval);
  await page.goto(elsewhere);
  const asked = page.waitForRequest(approval);
  await status.getByRole("button", { name: "Approve and apply" }).click();
  await asked;
  await page.getByRole("button", { name: /^Switch workspace/u }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Find a workspace")
    .fill("riverside");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "Switch workspace: Riverside Cafe, Main" })
    .waitFor();
  release();
  await page
    .getByText("The action in the other organisation is approved")
    .waitFor();
  const otherOrganisationClean =
    (await path()) === "/portal/riverside-cafe/main" &&
    (await status.count()) === 0;
  await page.unroute(approval, lateApproval);
  await page.goto(elsewhere);
  await showsState("Approved");
  await status.getByRole("button", { name: "Apply change" }).click();
  await showsState("Accepted");

  // Operations is a section of Today. A saved link to the old page must still
  // bring the operator to the approvals.
  await page.goto(`${origin}${workspace}/operations`);
  await page
    .getByRole("heading", { level: 1, name: "Today", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Approvals and activity", exact: true })
    .waitFor();
  const oldLinkApprovals = await approvals.getByRole("listitem").count();

  // One click approves and applies. The commerce engine gave no receipt, so
  // the page must not show one.
  await approvals
    .getByRole("button", { name: "Review change" })
    .first()
    .click();
  await status.getByRole("button", { name: "Approve and apply" }).click();
  await showsState("Accepted");
  const applied =
    (await status.getByRole("button", { name: "Apply change" }).count()) === 0;
  const receiptClaimed = (await status.locator(".action-receipt").count()) > 0;
  // The changes of the sign-in and of the other organisation are the others.
  await activity.getByText("Accepted", { exact: true }).nth(2).waitFor();

  // "Reject" asks one more time. "Keep proposal" goes back and changes
  // nothing.
  await approvals.getByRole("button", { name: "Review change" }).click();
  await showsState("Needs approval");
  await status.getByRole("button", { name: "Reject", exact: true }).click();
  await status.getByRole("button", { name: "Keep proposal" }).click();
  await status
    .getByRole("button", { name: "Approve and apply" })
    .waitFor({ timeout: 10_000 });
  await showsState("Needs approval");
  await status.getByRole("button", { name: "Reject", exact: true }).click();
  await status.getByRole("button", { name: "Reject change" }).click();
  await showsState("Rejected");
  await activity.getByText("Rejected", { exact: true }).waitFor();
  const decisionsLeft = await approvals.count();
  const activityTexts = await activity.getByRole("listitem").allInnerTexts();
  const todayFits = await fits();

  await navigation.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Connected", exact: true }).waitFor();
  const integrationsPath = await path();
  const integrationsOverview =
    (await page.getByRole("heading", { name: "Add an app" }).isVisible()) &&
    (await page.locator(".integration-detail").count()) === 0;
  const search = page.getByRole("searchbox", { name: "Search apps" });
  await search.fill("files");
  const driveSearch =
    (await page.getByRole("link", { name: /Google Drive/u }).isVisible()) &&
    (await page.getByRole("link", { name: /Slack/u }).count()) === 0;
  await search.fill("");
  const drive = page.getByRole("link", { name: /Google Drive/u }).first();
  await drive.click();
  const detailDialog = page.getByRole("dialog", { name: "Google Drive" });
  await detailDialog.waitFor();
  const driveDetail = await detailDialog
    .getByRole("heading", { name: "Google Drive", exact: true })
    .isVisible();
  await detailDialog.getByRole("button", { name: /Close/ }).click();
  await detailDialog.waitFor({ state: "hidden" });
  const backRestored = await drive.evaluate(
    (element) => element === document.activeElement,
  );

  // A phone starts with the drawer closed. The drawer opens from the top bar,
  // and a link in it opens the page and closes the drawer.
  await page.setViewportSize({ width: 390, height: 844 });
  await navigation.waitFor({ state: "hidden" });
  await drive.scrollIntoViewIfNeeded();
  const integrationsMobileFits = await fits();
  await page.getByRole("button", { name: /^Expand sidebar/u }).click();
  await navigation
    .getByRole("link", { name: "Today", exact: true })
    .click({ timeout: 10_000 });
  await navigation.waitFor({ state: "hidden" });
  await activity.waitFor();
  const drawerPath = await path();
  const todayMobileFits = await fits();
  return {
    organisationHeadLinks,
    todayPath,
    stepUpApplied,
    otherOrganisationClean,
    oldLinkApprovals,
    applied,
    receiptClaimed,
    decisionsLeft,
    activityTexts,
    todayFits,
    integrationsPath,
    integrationsOverview,
    driveSearch,
    driveDetail,
    backRestored,
    integrationsMobileFits,
    drawerPath,
    todayMobileFits,
  };
}
