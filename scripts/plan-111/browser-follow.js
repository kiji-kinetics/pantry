async (page) => {
  const WORKER = "http://127.0.0.1:8811";
  const PORTAL = "http://127.0.0.1:3111";
  const fixtures = JOURNEY_FIXTURES;
  const artifacts = JOURNEY_ARTIFACTS;
  const checks = [];
  const captures = [];
  function check(name, passed, detail) {
    checks.push({ name, passed: Boolean(passed), detail });
    if (!passed) throw new Error(`${name}: ${JSON.stringify(detail ?? null)}`);
  }
  async function until(name, read, accept, timeout = 8_000) {
    const deadline = Date.now() + timeout;
    let value;
    for (;;) {
      value = await read();
      if (accept(value)) return value;
      if (Date.now() > deadline)
        throw new Error(`${name}: ${JSON.stringify(value ?? null)}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  async function open(target, user, viewport) {
    const session = await target.request.post(
      `${WORKER}/test/session?user=${user}`,
    );
    if (!session.ok()) throw new Error(`Session failed for ${user}`);
    await target.setViewportSize(viewport);
    await target.goto(
      `${PORTAL}/books-preview.html?organisation=${fixtures.organisationId}`,
    );
    await target
      .locator('[data-sheet-key^="entry:"]')
      .first()
      .waitFor({ state: "visible" });
    await target
      .locator('.sheet-people-status[data-sync-state="synced"]')
      .waitFor({ state: "attached" });
  }
  const monthOn = (target) =>
    target.getByRole("combobox", { name: "Month" }).textContent();
  const followTag = (target) =>
    target
      .locator(".sheet-follow-tag")
      .textContent({ timeout: 500 })
      .catch(() => null);
  async function capture(target, name) {
    await target.screenshot({ path: `${artifacts}/${name}.png` });
    captures.push(`${name}.png`);
  }

  const aiko = page;
  const browser = page.context().browser();
  const benContext = await browser.newContext();
  await benContext.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + 30_000;
  });
  const ben = await benContext.newPage();
  try {
    await open(aiko, "Owner", { width: 1440, height: 900 });
    await open(ben, "Other", { width: 1100, height: 700 });
    await aiko.locator('[data-sheet-key$=":1:memo"]').first().click();
    const chip = ben.locator(".sheet-people button.sheet-peer-avatar").first();
    await chip.waitFor({ state: "visible" });

    await chip.click();
    await ben.getByRole("menuitem", { name: "Follow Owner" }).click();
    const tag = await until(
      "Ben's page says whom it follows",
      () => followTag(ben),
      (text) => text?.startsWith("Following Owner") ?? false,
    );
    check("the page names the person it follows", true, tag);
    const startMonth = await monthOn(ben);

    await aiko.getByRole("combobox", { name: "Month" }).click();
    await aiko.getByRole("option", { name: "April 2026" }).click();
    const cell = aiko.locator('[data-sheet-key$=":1:debit"]').first();
    await cell.waitFor({ state: "visible" });
    const key = await cell.getAttribute("data-sheet-key");
    await cell.click();
    const month = await until(
      "Ben's page shows Aiko's month",
      () => monthOn(ben),
      (text) => text === "April 2026",
    );
    check("Ben's page left its month for Aiko's", startMonth !== month, {
      startMonth,
      month,
    });
    await until(
      "Ben's page shows Aiko's cell",
      () =>
        ben
          .locator(`[data-sheet-key="${key}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );
    await until(
      "Ben sees the mark of Aiko's cell",
      () =>
        ben
          .locator(`.sheet-cell-mark:not([hidden])[data-mark-key="${key}"]`)
          .count(),
      (count) => count === 1,
    );
    await capture(ben, "follow-ben");

    const sheetTab = (target, name) =>
      target
        .getByRole("group", { name: "Sheets of the books" })
        .getByRole("button", { name: new RegExp(`^${name}`, "u") });
    const markOn = (target, markKey) =>
      target
        .locator(`.sheet-cell-mark:not([hidden])[data-mark-key="${markKey}"]`)
        .count();
    await sheetTab(aiko, "Accounts").click();
    const debits = aiko.locator(
      '[data-sheet-key^="trial:"][data-sheet-key$=":debit"]',
    );
    await debits.first().waitFor({ state: "visible" });
    const withDebit = await debits.evaluateAll((nodes) =>
      nodes
        .filter((node) => node.textContent.trim() !== "")
        .map((node) => node.dataset.sheetKey),
    );
    check(
      "the trial balance has an account with a debit",
      withDebit.length > 0,
    );
    const account = withDebit[0].split(":")[1];
    const closingKey = `trial:${account}:closing`;
    await aiko.locator(`[data-sheet-key="${closingKey}"]`).click();
    await until(
      "Ben's page shows Aiko's cell of the trial balance",
      () =>
        ben
          .locator(`[data-sheet-key="${closingKey}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );
    await until(
      "Ben sees the mark of Aiko's cell of the trial balance",
      () => markOn(ben, closingKey),
      (count) => count === 1,
    );
    const debitKey = `trial:${account}:debit`;
    const debitOnAiko = await aiko
      .locator(`[data-sheet-key="${debitKey}"]`)
      .boundingBox();
    await aiko.mouse.move(debitOnAiko.x + 4, debitOnAiko.y + 4);
    await aiko.mouse.move(
      debitOnAiko.x + debitOnAiko.width / 2,
      debitOnAiko.y + debitOnAiko.height / 2,
      { steps: 4 },
    );
    const debitOnBen = await ben
      .locator(`[data-sheet-key="${debitKey}"]`)
      .boundingBox();
    const pointer = await until(
      "Ben sees Aiko's pointer on the same cell of the trial balance",
      () =>
        ben.locator(".sheet-pointer:not([hidden])").evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return {
              anchor: node.dataset.pointerAnchor ?? null,
              x: box.left + 2,
              y: box.top + 2,
            };
          }),
        ),
      (pointers) =>
        pointers.length === 1 &&
        pointers[0].anchor === debitKey &&
        Math.abs(pointers[0].x - (debitOnBen.x + debitOnBen.width / 2)) <= 3 &&
        Math.abs(pointers[0].y - (debitOnBen.y + debitOnBen.height / 2)) <= 3,
    );
    check("the pointer is anchored to the cell of the trial balance", true, {
      pointer,
      debitOnBen,
    });
    await capture(ben, "follow-trial-balance-ben");

    const bill = aiko
      .locator('[data-sheet-key^="bill:"][data-sheet-key$=":memo"]')
      .first();
    await bill.waitFor({ state: "visible" });
    const billKey = await bill.getAttribute("data-sheet-key");
    await bill.click();
    await until(
      "Ben sees the mark of Aiko's bill to pay",
      () => markOn(ben, billKey),
      (count) => count === 1,
    );
    await capture(ben, "follow-bill-ben");

    await aiko
      .locator(`[data-sheet-key="trial:${account}:account"] button`)
      .click();
    const line = aiko
      .locator(
        `[data-sheet-key^="ledger:${account}:"][data-sheet-key$=":balance"]`,
      )
      .first();
    await line.waitFor({ state: "visible" });
    const lineKey = await line.getAttribute("data-sheet-key");
    await line.click();
    await until(
      "Ben's page opens the ledger and shows Aiko's line",
      () =>
        ben
          .locator(`[data-sheet-key="${lineKey}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );
    await until(
      "Ben sees the mark of Aiko's line of the ledger",
      () => markOn(ben, lineKey),
      (count) => count === 1,
    );
    const ledgerChip = await until(
      "Ben's chip of Aiko names the ledger",
      () => chip.getAttribute("aria-label"),
      (label) =>
        /^Owner · April 2026, Accounts, ledger of .+/u.test(label ?? ""),
    );
    check("the chip names the ledger of the account", true, ledgerChip);
    check(
      "Ben still follows Aiko",
      (await followTag(ben))?.startsWith("Following Owner") ?? false,
    );
    await capture(ben, "follow-ledger-ben");

    await sheetTab(aiko, "Close").click();
    const post = aiko
      .locator('[data-sheet-key^="close-post:"][data-sheet-key$=":entry"]')
      .first();
    await post.waitFor({ state: "visible" });
    const postKey = await post.getAttribute("data-sheet-key");
    await post.click();
    await until(
      "Ben's page shows Aiko's post on the Close sheet",
      () =>
        ben
          .locator(`[data-sheet-key="${postKey}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );
    await until(
      "Ben sees the mark of Aiko's post",
      () => markOn(ben, postKey),
      (count) => count === 1,
    );
    await capture(ben, "follow-close-ben");

    await aiko.getByRole("button", { name: "Show the lines" }).click();
    const statementLine = aiko
      .locator('[data-sheet-key^="statement:"][data-sheet-key$=":text"]')
      .first();
    await statementLine.waitFor({ state: "visible" });
    const statementKey = await statementLine.getAttribute("data-sheet-key");
    await statementLine.click();
    await until(
      "Ben's page opens the statement and shows Aiko's line",
      () =>
        ben
          .locator(`[data-sheet-key="${statementKey}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );
    await until(
      "Ben sees the mark of Aiko's line of the statement",
      () => markOn(ben, statementKey),
      (count) => count === 1,
    );
    const statementChip = await until(
      "Ben's chip of Aiko names the statement",
      () => chip.getAttribute("aria-label"),
      (label) =>
        label === "Owner · April 2026, Close, statement of Fixture Bank",
    );
    check("the chip names the statement of the bank", true, statementChip);
    await capture(ben, "follow-statement-ben");

    await sheetTab(aiko, "Year").click();
    const yearCell = aiko
      .locator(
        '[data-sheet-key^="year:balance-sheet:"][data-sheet-key$=":amount"]',
      )
      .first();
    await yearCell.waitFor({ state: "visible" });
    const yearKey = await yearCell.getAttribute("data-sheet-key");
    await yearCell.click();
    await until(
      "Ben sees the mark of Aiko's cell on the Year sheet",
      () => markOn(ben, yearKey),
      (count) => count === 1,
    );
    await capture(ben, "follow-year-ben");
    await sheetTab(aiko, "Journal").click();
    await aiko.locator(`[data-sheet-key="${key}"]`).click();
    await until(
      "Ben's page goes back to the journal with Aiko",
      () =>
        ben
          .locator(`[data-sheet-key="${key}"]`)
          .isVisible()
          .catch(() => false),
      (visible) => visible,
    );

    await ben.mouse.move(500, 500);
    await ben.mouse.wheel(0, 200);
    await until(
      "the follow stops when Ben scrolls",
      () => followTag(ben),
      (text) => text === null,
    );
    await aiko.getByRole("combobox", { name: "Month" }).click();
    await aiko.getByRole("option", { name: startMonth }).click();
    await aiko.locator('[data-sheet-key$=":1:memo"]').first().click();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    check(
      "Ben's page stays where it is after the follow",
      (await monthOn(ben)) === "April 2026",
      await monthOn(ben),
    );

    for (const target of [ben, aiko]) {
      await sheetTab(target, "Accounts").click();
      const back = target.getByRole("button", {
        name: "Back to the trial balance",
      });
      if (await back.isVisible().catch(() => false)) await back.click();
    }
    const closing = "trial:ordinary_deposits:closing";
    await ben
      .locator(`[data-sheet-key="${closing}"]`)
      .waitFor({ state: "visible" });
    await aiko.locator(`[data-sheet-key="${closing}"]`).click();
    await until(
      "Ben's chip shows Aiko on the Accounts sheet of her month",
      () => chip.getAttribute("aria-label"),
      (label) => label === `Owner · ${startMonth}, Accounts`,
    );
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    check(
      "Ben's April shows no mark of Aiko's cell of another month",
      (await markOn(ben, closing)) === 0,
    );
    await ben.getByRole("combobox", { name: "Month" }).click();
    await ben.getByRole("option", { name: startMonth }).click();
    await until(
      "on Aiko's month, Ben's page shows her mark",
      () => markOn(ben, closing),
      (count) => count === 1,
    );
    await capture(ben, "follow-month-mark-ben");

    const aikoTab = await page.context().newPage();
    await aikoTab.goto(
      `${PORTAL}/books-preview.html?organisation=${fixtures.organisationId}`,
    );
    await aikoTab
      .locator('.sheet-people-status[data-sync-state="synced"]')
      .waitFor({ state: "attached" });
    const avatarColors = (target, name) =>
      target
        .locator(
          `.sheet-people .sheet-peer-avatar[aria-label^="${name}"], .sheet-people .sheet-peer-avatar[title^="${name}"]`,
        )
        .evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).backgroundColor),
        );
    const benSees = await until(
      "Ben's page shows both tabs of Aiko",
      () => avatarColors(ben, "Owner"),
      (colors) => colors.length === 2,
    );
    check(
      "both tabs of one person have one colour",
      benSees[0] === benSees[1],
      benSees,
    );
    const ownChips = await aiko
      .locator(".sheet-people button.sheet-peer-avatar")
      .count();
    check(
      "Aiko's page offers no chip of her own second tab",
      ownChips === 1,
      ownChips,
    );
    await aikoTab.close();
    await until(
      "Ben's page shows one tab of Aiko again",
      () => avatarColors(ben, "Owner"),
      (colors) => colors.length === 1,
    );

    await sheetTab(aiko, "Journal").click();
    await aiko.locator('[data-sheet-key$=":1:memo"]').first().click();
    const aikoChip = aiko
      .locator(".sheet-people button.sheet-peer-avatar")
      .first();
    const openMenu = async (target, avatar) => {
      await target.mouse.move(10, 10);
      await target.evaluate(() => window.scrollTo(0, 0));
      const box = await avatar.boundingBox();
      await target.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await until(
      "Ben's chip shows Aiko on the journal",
      () => chip.getAttribute("aria-label"),
      (label) => label?.endsWith("Journal") ?? false,
    );
    await openMenu(ben, chip);
    await openMenu(aiko, aikoChip);
    await Promise.all([
      ben.getByRole("menuitem", { name: "Follow Owner" }).click(),
      aiko.getByRole("menuitem", { name: "Follow Other" }).click(),
    ]);
    const sheetOn = (target) =>
      target
        .getByRole("group", { name: "Sheets of the books" })
        .locator('button[aria-pressed="true"]')
        .textContent()
        .catch(() => "");
    const seen = { aiko: [], ben: [] };
    for (let tick = 0; tick < 40; tick += 1) {
      seen.aiko.push(await sheetOn(aiko));
      seen.ben.push(await sheetOn(ben));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const changes = (list) =>
      list.filter((each, at) => at > 0 && each !== list[at - 1]).length;
    const settled = (list) => new Set(list.slice(-15)).size === 1;
    check(
      "two people who follow each other do not swap sheets for ever",
      changes(seen.aiko) <= 2 &&
        changes(seen.ben) <= 2 &&
        settled(seen.aiko) &&
        settled(seen.ben),
      { aiko: changes(seen.aiko), ben: changes(seen.ben), seen },
    );
    await capture(ben, "follow-mutual-ben");
    return { result: "passed", checks, captures };
  } catch (error) {
    await capture(aiko, "follow-failure-aiko").catch(() => {});
    await capture(ben, "follow-failure-ben").catch(() => {});
    return { result: "failed", error: String(error), checks, captures };
  } finally {
    await benContext.close();
  }
};
