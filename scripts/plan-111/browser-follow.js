async (page) => {
  // Follow a person on the Books page, in real browsers against a local
  // Worker with its own D1 and its own ledger engine (Plan 111, phase 4).
  //
  // 1. Ben chooses Follow on Aiko's chip: his page says "Following Owner"
  //    and draws a line in her colour.
  // 2. Aiko goes to the month of the opening balances and selects a cell:
  //    Ben's page shows that month and her cell.
  // 3. Ben scrolls: the follow stops, and a later move of Aiko leaves his
  //    page where it is.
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
  const ben = await benContext.newPage();
  try {
    await open(aiko, "Owner", { width: 1440, height: 900 });
    await open(ben, "Other", { width: 1100, height: 700 });
    // Aiko's chip offers Follow only once she has a place.
    await aiko.locator('[data-sheet-key$=":1:memo"]').first().click();
    const chip = ben.locator(".sheet-people button.sheet-peer-avatar").first();
    await chip.waitFor({ state: "visible" });

    // 1. Ben follows Aiko.
    await chip.click();
    await ben.getByRole("menuitem", { name: "Follow Owner" }).click();
    const tag = await until(
      "Ben's page says whom it follows",
      () => followTag(ben),
      (text) => text?.startsWith("Following Owner") ?? false,
    );
    check("the page names the person it follows", true, tag);
    const startMonth = await monthOn(ben);

    // 2. Aiko goes to the month of the opening balances and selects a cell.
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

    // 3. Ben scrolls: the follow stops.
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
    return { result: "passed", checks, captures };
  } catch (error) {
    await capture(aiko, "follow-failure-aiko").catch(() => {});
    await capture(ben, "follow-failure-ben").catch(() => {});
    return { result: "failed", error: String(error), checks, captures };
  } finally {
    await benContext.close();
  }
};
