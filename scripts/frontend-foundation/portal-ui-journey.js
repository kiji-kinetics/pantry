// Run with playwright-cli run-code against the Portal Vite server.
// The dedicated previews provide data. Real components produce every outcome.
async function verifyPortalInterface(page) {
  const origin = new URL(page.url()).origin;
  const evidence = "output/playwright/ui-inventory";
  const checks = [];

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${origin}/commerce-preview.html?page=checkout&scenario=retry`,
  );
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await retry.waitFor();
  await retry.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("region", { name: "How customers buy", exact: true })
    .waitFor();
  if (await retry.count())
    throw new Error("Checkout recovery retained the failed state.");
  await page
    .getByRole("button", {
      name: "Cafe pickup and delivery Revision 4 Draft",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Hide settings", exact: true })
    .waitFor();
  checks.push(
    "Checkout recovers by keyboard after a failed read, then opens its draft editor.",
  );
  await page.screenshot({ path: `${evidence}/checkout-after.png` });

  await page.goto(`${origin}/access-preview.html?scenario=populated`);
  const tokens = page.getByRole("spinbutton", { name: "Tokens", exact: true });
  await tokens.waitFor();
  const originalTokens = await tokens.inputValue();
  await tokens.fill("12345");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  if ((await tokens.inputValue()) !== originalTokens) {
    throw new Error("Budget reset did not restore the current token limit.");
  }
  await page.locator("#ai-budgets").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${evidence}/access-budget-after.png` });
  await page.setViewportSize({ width: 320, height: 800 });
  const share = page.getByRole("button", {
    name: "Share a system",
    exact: true,
  });
  await share.scrollIntoViewIfNeeded();
  const shareBounds = await share.boundingBox();
  if (
    shareBounds === null ||
    shareBounds.width < 100 ||
    shareBounds.height > 80
  ) {
    throw new Error("The narrow sharing action is compressed.");
  }
  await page.screenshot({ path: `${evidence}/access-narrow-after.png` });
  await tokens.scrollIntoViewIfNeeded();
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("The budget form exceeds the narrow viewport.");
  }
  checks.push(
    "Budget reset preserves current limits; the narrow form and sharing action remain usable.",
  );

  await page.goto(`${origin}/commerce-preview.html?page=orders`);
  const table = page.getByRole("region", {
    name: "Orders table",
    exact: true,
  });
  await table.waitFor();
  await table.focus();
  for (let index = 0; index < 12; index += 1)
    await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    "document.querySelector('.crm-scroll').scrollLeft > 0",
  );
  if (
    (await page.evaluate("document.querySelector('.crm-scroll').scrollLeft")) <=
    0
  ) {
    throw new Error("The narrow order table cannot scroll by keyboard.");
  }
  await page
    .getByRole("button", { name: /Lifecycle/ })
    .first()
    .waitFor();
  await page.screenshot({ path: `${evidence}/orders-narrow-after.png` });
  checks.push("The narrow order table reveals trailing columns by keyboard.");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/agents-preview.html`);
  const createAgent = page.getByRole("button", {
    name: "Create agent",
    exact: true,
  });
  await createAgent.waitFor();
  await page.screenshot({ path: `${evidence}/agents-after.png` });
  await createAgent.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.waitForFunction(
    "document.activeElement === document.querySelector('.agents-page-heading .agent-console-new')",
  );
  checks.push(
    "The agent dialog opens by keyboard, closes with Escape, and restores focus.",
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${origin}/brain-preview.html`);
  await page
    .getByRole("navigation", { name: "Knowledge views", exact: true })
    .waitFor();
  const counts = page.locator(".brain-count");
  const firstCount = await counts.nth(0).boundingBox();
  const secondCount = await counts.nth(1).boundingBox();
  if (
    firstCount === null ||
    secondCount === null ||
    Math.abs(firstCount.y - secondCount.y) > 1
  ) {
    throw new Error("Brain summaries do not share a row at narrow width.");
  }
  await page.screenshot({ path: `${evidence}/brain-narrow-after.png` });
  await page.getByRole("link", { name: "Knowledge", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Knowledge", exact: true }).waitFor();
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("Brain exceeds the narrow viewport.");
  }
  checks.push(
    "Brain uses two summary columns at 320 pixels and retains keyboard view navigation with reduced motion.",
  );

  // The preview answers every connector route and keeps its state in the tab.
  await page.setViewportSize({ width: 1440, height: 1000 });
  const connector = `${origin}/integrations-preview.html?customConnector=preview_connector&connectorState=review`;
  await page.goto(connector);
  await page.evaluate("sessionStorage.clear()");
  await page.goto(connector);
  const drawer = page.locator("dialog[open]");
  const key = drawer.getByLabel("API key", { exact: true });
  await key.fill("wrong");
  await drawer
    .getByRole("button", { name: "Approve and connect", exact: true })
    .click();
  await drawer.getByText("Test failed", { exact: true }).waitFor();
  await key.fill("preview-key");
  await drawer.getByRole("button", { name: "Try again", exact: true }).click();
  await drawer.getByText("Kyoto bakery", { exact: true }).waitFor();
  if (
    await drawer.getByRole("button", { name: "Approve", exact: true }).count()
  ) {
    throw new Error("The approved connector still asks for its approval.");
  }
  await drawer.screenshot({ path: `${evidence}/custom-connector-after.png` });
  checks.push(
    "One press approves a custom connector and tests its key; a key that fails is named in place, and one more press connects the account.",
  );

  // Today: the preview answers each read. A started bake is the one write,
  // and only an approval of that proposal changes its row.
  await page.goto(`${origin}/home-preview.html?scenario=late`);
  const bake = page.getByRole("region", { name: "Bake", exact: true });
  const brownButter = bake
    .getByRole("listitem")
    .filter({ hasText: "Brown butter financier" });
  await brownButter.getByText("48", { exact: true }).waitFor();
  await brownButter.getByRole("button", { name: "Start", exact: true }).focus();
  await page.keyboard.press("Enter");
  await brownButter.getByText("Bake run: running.", { exact: true }).waitFor();
  if (
    await brownButter
      .getByRole("button", { name: "Start", exact: true })
      .count()
  ) {
    throw new Error("A started bake can start a second time.");
  }
  const oolong = bake
    .getByRole("listitem")
    .filter({ hasText: "Oolong financier" });
  if (
    (await oolong
      .getByRole("button", { name: "Start", exact: true })
      .count()) !== 1
  ) {
    throw new Error("A started bake changed the row of another product.");
  }
  await page
    .getByRole("region", { name: "Order", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Almond flour" })
    .getByText("5", { exact: true })
    .waitFor();
  const failedPayments = await page
    .getByRole("region", { name: "Problems", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "2 payments failed" })
    .getByRole("link", { name: "Open", exact: true })
    .getAttribute("href");
  if (failedPayments === null || !failedPayments.endsWith("/payments")) {
    throw new Error("The failed payments row does not open Payments.");
  }
  await page.screenshot({
    path: `${evidence}/today-after.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 800 });
  if (
    !(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
  ) {
    throw new Error("Today exceeds the narrow viewport.");
  }
  // The read answers newest first; the order that waits longest is on top.
  const firstOrder = await page
    .getByRole("region", { name: "Pack and ship", exact: true })
    .getByRole("listitem")
    .first()
    .innerText();
  if (!firstOrder.includes("Order #1048"))
    throw new Error(`The oldest open order is not first: ${firstOrder}.`);
  // A low product with no proposal is work to look at, not "nothing to bake".
  const sesame = bake
    .getByRole("listitem")
    .filter({ hasText: "Sesame financier" });
  await sesame.getByText(/No bake is proposed/).waitFor();
  if (await sesame.getByText("0", { exact: true }).count())
    throw new Error("A product below its level reads as nothing to bake.");
  // In shadow mode an approval sends nothing, so no text may say that it bakes.
  await page.goto(`${origin}/home-preview.html?scenario=shadow`);
  const shadowRow = page
    .getByRole("region", { name: "Bake", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Brown butter financier" });
  await shadowRow.getByRole("button", { name: "Approve", exact: true }).click();
  await shadowRow.getByText("Shadow run: running.", { exact: true }).waitFor();
  if (await page.getByRole("button", { name: "Start", exact: true }).count())
    throw new Error("Shadow mode offers to start a bake.");
  await page
    .getByRole("region", { name: "Problems", exact: true })
    .getByText(/Order #1042, /)
    .waitFor();
  await page.goto(`${origin}/home-preview.html`);
  await page.getByText("No problems.", { exact: true }).waitFor();
  await page.getByText("Nothing to order.", { exact: true }).waitFor();
  await page.getByText("No open orders.", { exact: true }).waitFor();
  if (await page.getByRole("button", { name: "Start", exact: true }).count()) {
    throw new Error("A day with enough stock offers a bake to start.");
  }
  checks.push(
    "Today starts one bake by keyboard and leaves the other rows; each problem row opens its page; a quiet day shows no work, and the page fits 320 pixels.",
  );

  // The sidebar: nine entries, and the pages of an entry as tabs under its name.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/shell-preview.html`);
  const sidebar = page.getByRole("navigation", {
    name: "Workspace pages",
    exact: true,
  });
  await sidebar.getByRole("link", { name: "Today", exact: true }).waitFor();
  const entries = [
    { name: "Today", title: "Today", tabs: [] },
    {
      name: "Orders",
      title: "Orders",
      tabs: ["Orders", "Order queue", "Payments", "Payouts"],
    },
    { name: "Register", title: "Register", tabs: [] },
    {
      name: "Products",
      title: "Products",
      tabs: ["Products", "Menus", "Recipes", "Costs & margins"],
    },
    {
      name: "Kitchen",
      title: "Kitchen",
      tabs: ["Bakes", "Production requests", "Production", "Devices"],
    },
    {
      name: "Stock",
      title: "Stock",
      tabs: ["Ingredients & supplies", "Purchasing"],
    },
    // The Inbox heads itself, and Agents draws its own title.
    { name: "Inbox", title: null, tabs: [] },
    { name: "Agents", title: null, tabs: ["Agents", "Knowledge"] },
    {
      name: "Settings",
      title: "Settings",
      tabs: [
        "Integrations",
        "Checkout",
        "Counters & payments",
        "Vault",
        "API keys",
        "Jev",
        "Billing",
        "Access and data flow",
        "Workspace settings",
      ],
    },
  ];
  const sidebarNames = await sidebar.getByRole("link").allInnerTexts();
  if (sidebarNames.join("|") !== entries.map((entry) => entry.name).join("|"))
    throw new Error(`The sidebar shows ${sidebarNames.join(", ")}.`);
  for (const entry of entries) {
    await sidebar.getByRole("link", { name: entry.name, exact: true }).click();
    await sidebar
      .locator('a[aria-current="page"]')
      .filter({ hasText: entry.name })
      .waitFor();
    if ((await sidebar.locator('a[aria-current="page"]').count()) !== 1)
      throw new Error(`${entry.name} is not the one active entry.`);
    const title = page.locator("h1#portal-page-title");
    const shownTitle =
      (await title.count()) === 0 ? null : await title.innerText();
    if (shownTitle !== entry.title)
      throw new Error(`${entry.name} shows the title ${shownTitle}.`);
    const strip = page.getByRole("navigation", {
      name: `${entry.name} pages`,
      exact: true,
    });
    const tabs =
      (await strip.count()) === 0
        ? []
        : await strip.getByRole("link").allInnerTexts();
    if (tabs.join("|") !== entry.tabs.join("|"))
      throw new Error(`${entry.name} shows the tabs ${tabs.join(", ")}.`);
    if (
      entry.tabs.length > 0 &&
      (await strip.locator('a[aria-current="page"]').innerText()) !==
        entry.tabs[0]
    )
      throw new Error(`${entry.name} does not open on its first page.`);
  }
  // A tab opens its page by keyboard, and its entry stays the active one.
  await sidebar.getByRole("link", { name: "Orders", exact: true }).click();
  const orderPages = page.getByRole("navigation", {
    name: "Orders pages",
    exact: true,
  });
  await orderPages.getByRole("link", { name: "Payouts", exact: true }).focus();
  await page.keyboard.press("Enter");
  await orderPages
    .locator('a[aria-current="page"]')
    .filter({ hasText: "Payouts" })
    .waitFor();
  if (
    (await sidebar.locator('a[aria-current="page"]').innerText()) !== "Orders"
  )
    throw new Error("The Payouts tab moved the active entry from Orders.");
  await page.screenshot({ path: `${evidence}/sidebar-entries-after.png` });
  // On a narrow screen the nine Settings tabs are one row that scrolls, and
  // the open tab is in view.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/shell-preview.html?page=settings`);
  const settingsPages = page.getByRole("navigation", {
    name: "Settings pages",
    exact: true,
  });
  const openTab = settingsPages.locator('a[aria-current="page"]');
  await openTab.waitFor();
  const narrow = await page.evaluate(() => {
    const strip = document.querySelector(".pantry-page-tabs");
    const tab = strip?.querySelector('[aria-current="page"]');
    if (!(strip instanceof HTMLElement) || !(tab instanceof HTMLElement))
      return null;
    const stripBox = strip.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    return {
      label: tab.innerText,
      pageOverflows:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
      oneRow: stripBox.height < 2 * tabBox.height,
      tabInView:
        tabBox.left >= stripBox.left - 1 && tabBox.right <= stripBox.right + 1,
    };
  });
  if (
    narrow === null ||
    narrow.label !== "Workspace settings" ||
    narrow.pageOverflows ||
    !narrow.oneRow ||
    !narrow.tabInView
  )
    throw new Error(
      `The narrow Settings tabs are wrong: ${JSON.stringify(narrow)}.`,
    );
  await page.screenshot({ path: `${evidence}/sidebar-tabs-narrow-after.png` });
  checks.push(
    "The sidebar opens nine entries; an entry with several pages shows them as tabs, a tab opens by keyboard, and nine tabs fit a narrow screen as one row with the open tab in view.",
  );

  return { status: "passed", checks, screenshots: evidence };
}
