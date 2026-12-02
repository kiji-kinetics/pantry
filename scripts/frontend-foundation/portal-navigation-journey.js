// Run after scripts/frontend-foundation/portal-fixture.js in the same CLI session.
// How an operator gets in and moves between pages: sign-in, page search,
// Back, reload, a slow page, the workspace switch and the sidebar.
async function portalNavigationJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const workspace = "/portal/cafe-browser-lab/main";
  const path = () => page.evaluate(() => location.pathname);
  const title = (name) =>
    page
      .getByRole("heading", { level: 1, name, exact: true })
      .waitFor({ timeout: 10_000 });
  const focused = (locator) =>
    locator.evaluate((element) => element === document.activeElement);
  const titleFocused = async () => {
    await page.locator("#portal-page-title:focus").waitFor({ timeout: 5_000 });
    return true;
  };
  const searchInput = page.getByRole("combobox", {
    name: "Search workspace pages",
    exact: true,
  });
  const searchFor = async (query) => {
    await page.keyboard.press("ControlOrMeta+K");
    await searchInput.fill(query);
    await page.keyboard.press("Enter");
  };
  const orderRow = page.getByText("Order #1041 · Aiko Sato").first();
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // A person who is signed out and opens a saved link signs in and comes back
  // to that link.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${origin}/portal/a-saved-link`);
  await title("Sign in to Kiji Pantry");
  const signInFocused = await focused(
    page.getByRole("heading", { level: 1 }).first(),
  );
  const signInReturn = new URLSearchParams(
    (
      await page
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href")
    ).split("?")[1],
  ).get("returnTo");
  const signInFits = await page.evaluate(() => globalThis.pageFits());

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/portal?p21_auth=1&p21_provider=1`);
  await page.evaluate(() => {
    document.cookie =
      "pantry_csrf=csrf_frontend_foundation; path=/; SameSite=Lax";
  });
  await page.goto(`${origin}${workspace}`);
  await title("Today");

  // The page search, by keyboard. The page stays one document all the way.
  await page.evaluate(() => {
    globalThis.__navigationJourney = true;
  });
  const searchButton = page.getByRole("button", {
    name: "Search workspace",
    exact: true,
  });
  await searchButton.focus();
  await page.keyboard.press("ControlOrMeta+K");
  const searchFocused = await focused(searchInput);
  await page.keyboard.press("Escape");
  await searchInput.waitFor({ state: "hidden" });
  await page.waitForFunction(() =>
    document.activeElement?.matches("[data-workspace-search]"),
  );
  await searchFor("customer orders");
  await title("Orders");
  const searchOpened = (await path()) === `${workspace}/orders`;
  const searchMovedFocus = await titleFocused();
  await page.goBack();
  await title("Today");
  const backPath = await path();
  await page.goForward();
  await title("Orders");
  const forwardPath = await path();

  // The read of Products is slow and the operator goes on to Orders. The late
  // answer must not bring Products back.
  let release = () => {};
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let heldReads = 0;
  const inventory = /\/commerce\/inventory$/u;
  const hold = async (route) => {
    heldReads += 1;
    await held;
    await route.fallback();
  };
  await page.route(inventory, hold);
  const asked = page.waitForRequest(inventory);
  await searchFor("products");
  await title("Products");
  await asked;
  await searchFor("customer orders");
  await title("Orders");
  const answered = page
    .waitForResponse(inventory, { timeout: 5_000 })
    .catch(() => null);
  release();
  await answered;
  await page.waitForTimeout(300);
  await page.unroute(inventory, hold);
  await orderRow.waitFor();
  const slowPageStaysAway =
    heldReads > 0 &&
    (await path()) === `${workspace}/orders` &&
    (await page.getByText("Autumn gift box").count()) === 0;
  const oneDocument = await page.evaluate(
    () => globalThis.__navigationJourney === true,
  );
  await page.reload();
  await title("Orders");
  await orderRow.waitFor();
  const reloadPath = await path();

  // An order to pack on Today opens that order.
  await page.goto(`${origin}${workspace}`);
  await title("Today");
  const order = page.locator(`main a[href="${workspace}/orders/order_1041"]`);
  await order.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(`**${workspace}/orders/order_1041`);
  await page.goBack();
  await title("Today");

  // The workspace switch, by keyboard, to a workspace of another organisation.
  // Each organisation name is a plain heading, with its workspaces clickable under it.
  const switcher = page.getByRole("button", { name: /^Switch workspace/u });
  await switcher.focus();
  await page.keyboard.press("Enter");
  const switcherDialog = page.getByRole("dialog", {
    name: "Organisations and workspaces",
    exact: true,
  });
  await switcherDialog
    .locator('a[href="/portal/riverside-cafe/main"]')
    .waitFor();
  const switcherOrganisationsUnlinked =
    (await switcherDialog
      .locator(
        'a[href="/portal/cafe-browser-lab"], a[href="/portal/riverside-cafe"]',
      )
      .count()) === 0 &&
    (await switcherDialog
      .getByRole("group", { name: "Riverside Cafe", exact: true })
      .locator('a[href="/portal/riverside-cafe/main"]')
      .count()) === 1;
  await switcherDialog.getByLabel("Find a workspace").fill("riverside");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/portal/riverside-cafe/main");
  await title("Today");
  await page
    .getByRole("button", { name: "Switch workspace: Riverside Cafe, Main" })
    .waitFor();
  const switchMovedFocus = await titleFocused();
  await page.goto(`${origin}${workspace}`);
  await title("Today");

  // The account menu. Escape closes it and gives the focus back.
  const account = page.locator("summary[aria-label^='Account:']").last();
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await account.focus();
  await page.keyboard.press("Enter");
  await signOut.waitFor();
  await page.keyboard.press("Escape");
  await signOut.waitFor({ state: "hidden" });
  const accountFocusReturned = await focused(account);

  // The browser keeps the collapsed rail, and each entry keeps its name. A
  // phone has its own drawer, so it does not change this choice. A person who
  // asks for less motion sees the rail change at once.
  const sidebar = page.getByRole("navigation", {
    name: "Workspace pages",
    exact: true,
  });
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const expand = page.getByRole("button", { name: /^Expand sidebar/u });
  await expand.waitFor();
  await page.reload();
  await title("Today");
  await expand.waitFor();
  const entries = await sidebar.getByRole("link").count();
  const railNamed =
    entries > 0 &&
    entries === (await sidebar.getByRole("link", { name: /\w/u }).count());
  await page.setViewportSize({ width: 390, height: 844 });
  await expand.click();
  await sidebar.waitFor();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await sidebar.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await sidebar.waitFor();
  const railStaysCollapsed = await expand.isVisible();
  // The change of the width moves the rail too; that motion ends first.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expand.click();
  const longestMotionMs = await page.evaluate(() =>
    Math.max(
      0,
      ...document
        .getAnimations()
        .map((animation) =>
          Number(animation.effect?.getComputedTiming().duration ?? 0),
        ),
    ),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("button", { name: "Collapse sidebar" }).waitFor();

  // Slack lost its access. The operator reads why in plain words, and one
  // sign-in repairs it.
  await page.goto(`${origin}${workspace}/integrations`);
  const main = page.locator("main");
  await main.getByRole("link", { name: /^Reconnect Slack/u }).click();
  const slack = page.getByRole("dialog", { name: "Slack", exact: true });
  const reconnect = slack.getByRole("button", {
    name: "Reconnect Slack in a popup",
  });
  await reconnect.waitFor();
  const slackReasonHidden = !(await page.locator("body").innerText()).includes(
    "oauth_scope_revoked",
  );
  const popup = page.waitForEvent("popup");
  await reconnect.click();
  const signInWindow = await popup;
  if (!signInWindow.isClosed()) await signInWindow.waitForEvent("close");
  await page.getByText("Slack connected.", { exact: true }).waitFor();
  await reconnect.waitFor({ state: "hidden" });
  await slack.getByRole("button", { name: /^Close/u }).click();
  await main
    .getByRole("link", { name: /^Manage Slack: Café acceptance Slack/u })
    .waitFor();
  const slackConnected =
    (await main.getByRole("link", { name: /^Reconnect Slack/u }).count()) === 0;
  return {
    signInFocused,
    signInReturn,
    signInFits,
    searchFocused,
    searchOpened,
    searchMovedFocus,
    backPath,
    forwardPath,
    slowPageStaysAway,
    oneDocument,
    reloadPath,
    switcherOrganisationsUnlinked,
    switchMovedFocus,
    accountFocusReturned,
    railNamed,
    railStaysCollapsed,
    longestMotionMs,
    slackReasonHidden,
    slackConnected,
  };
}
