async (page) => {
  // The Books page with two people, in real browsers against a local Worker
  // with its own D1 and its own ledger engine (Plan 111, phase 2).
  //
  // Aiko (the owner) has a wide window. Ben (an administrator) has a narrow
  // window, scrolled down.
  //
  // 1. Each page shows both people.
  // 2. Aiko's pointer over a cell shows on the same cell of Ben's page.
  // 3. Ben selects a cell: Aiko sees its border and his name tag.
  // 4. Ben edits an entry: Aiko sees "Other edits this entry" around it.
  // 5. A day close posts seven entries: Ben's page shows them with no
  //    reload, after one read of the month.
  // 6. Aiko edits the same entry and saves first. Ben's save is refused:
  //    his page says that Aiko changed the entry, and his typed reason stays.
  // 7. Ben opens the ledger of the bank account: two new entries show in it
  //    with no reload. Back on the trial balance, an entry of last month
  //    changes the opening balance of this month with no reload.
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

  /** Signs a person in and opens the journal of this month. */
  async function open(target, user, viewport) {
    const session = await target.request.post(
      `${WORKER}/test/session?user=${user}`,
    );
    if (!session.ok()) throw new Error(`Session failed for ${user}`);
    const reads = { month: 0 };
    target.on("request", (request) => {
      if (request.url().includes("/books/months/")) reads.month += 1;
    });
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
    return reads;
  }
  const peopleOn = (target) =>
    target.locator(".sheet-people .sheet-peer-avatar").count();
  const pointersOn = (target) =>
    target.locator(".sheet-pointer:not([hidden])").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return {
          name: node.querySelector(".sheet-pointer-name")?.textContent ?? "",
          x: box.left + 2,
          y: box.top + 2,
          anchor: node.dataset.pointerAnchor ?? null,
        };
      }),
    );
  const marksOn = (target) =>
    target.locator(".sheet-cell-mark:not([hidden])").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return {
          key: node.dataset.markKey,
          group: node.dataset.markGroup === "true",
          tag: node.querySelector(".sheet-cell-mark-tag")?.textContent ?? "",
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
        };
      }),
    );
  const cellRect = (target, key) =>
    target.locator(`[data-sheet-key="${key}"]`).evaluate((node) => {
      const box = node.getBoundingClientRect();
      return {
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
      };
    });
  async function capture(target, name) {
    await target.screenshot({ path: `${artifacts}/${name}.png` });
    captures.push(`${name}.png`);
  }

  const aiko = page;
  const browser = page.context().browser();
  const benContext = await browser.newContext();
  const ben = await benContext.newPage();
  try {
    // 1. Both people open the journal of this month.
    await open(aiko, "Owner", { width: 1440, height: 900 });
    const benReads = await open(ben, "Other", { width: 1100, height: 700 });
    await until(
      "both pages show two people",
      async () => [await peopleOn(aiko), await peopleOn(ben)],
      ([a, b]) => a === 2 && b === 2,
    );

    // 2. Aiko's pointer over the memo of the third entry.
    const memoKey = await aiko
      .locator('[data-sheet-key$=":1:memo"]')
      .nth(2)
      .getAttribute("data-sheet-key");
    const entry = memoKey.split(":")[1];
    await ben.locator(`[data-sheet-key="${memoKey}"]`).scrollIntoViewIfNeeded();
    await ben.evaluate(() => window.scrollBy(0, 40));
    const onAiko = await cellRect(aiko, memoKey);
    const onBen = await cellRect(ben, memoKey);
    check(
      "the cell is at a different place on each page",
      Math.abs(onAiko.left - onBen.left) > 20 ||
        Math.abs(onAiko.top - onBen.top) > 20 ||
        Math.abs(onAiko.width - onBen.width) > 20,
      { onAiko, onBen },
    );
    const share = { x: 0.3, y: 0.5 };
    await aiko.mouse.move(onAiko.left + 2, onAiko.top + 2);
    await aiko.mouse.move(
      onAiko.left + onAiko.width * share.x,
      onAiko.top + onAiko.height * share.y,
      { steps: 4 },
    );
    const seen = await until(
      "Ben sees Aiko's pointer on the same cell",
      () => pointersOn(ben),
      (pointers) =>
        pointers.length === 1 &&
        pointers[0].anchor === memoKey &&
        Math.abs(pointers[0].x - (onBen.left + onBen.width * share.x)) <= 3 &&
        Math.abs(pointers[0].y - (onBen.top + onBen.height * share.y)) <= 3,
    );
    check(
      "the pointer has the name of its person",
      seen[0].name === "Owner",
      seen[0],
    );
    await capture(ben, "books-pointer-ben");

    // 3. Ben selects the debit of the same entry.
    const debitKey = `entry:${entry}:1:debit`;
    await ben.locator(`[data-sheet-key="${debitKey}"]`).click();
    const cellMark = await until(
      "Aiko sees Ben's border and name tag on the cell",
      () => marksOn(aiko),
      (marks) =>
        marks.some((mark) => mark.key === debitKey && mark.tag === "Other"),
    );
    const debitOnAiko = await cellRect(aiko, debitKey);
    const mark = cellMark.find((each) => each.key === debitKey);
    check(
      "the mark covers the cell",
      Math.abs(mark.left - debitOnAiko.left) <= 1 &&
        Math.abs(mark.top - debitOnAiko.top) <= 1 &&
        Math.abs(mark.width - debitOnAiko.width) <= 1,
      { mark, debitOnAiko },
    );

    // 4. Ben edits the entry: Aiko sees the warning around its rows.
    await ben.locator(`[data-sheet-key="${memoKey}"]`).dblclick();
    await ben.locator(".books-reason").waitFor({ state: "visible" });
    const warned = await until(
      "Aiko sees that Ben edits the entry",
      () => marksOn(aiko),
      (marks) =>
        marks.some(
          (each) =>
            each.group &&
            each.key === `entry:${entry}:` &&
            each.tag === "Other edits this entry",
        ),
    );
    check(
      "the warning is around the rows of the entry",
      warned.length > 0,
      warned,
    );
    await capture(aiko, "books-edit-warning-aiko");

    // 5. A day close posts seven entries: one read of the month on Ben's
    //    page, and the entries show with no reload.
    await ben.waitForTimeout(600);
    const barBefore = await ben
      .locator(".sheet-bar-coord")
      .first()
      .textContent();
    const readsBefore = benReads.month;
    const close = await fetch(
      `${WORKER}/test/books/entries?organisation=${fixtures.organisationId}&user=${fixtures.users.Owner}&count=7&label=Close`,
      { method: "POST" },
    );
    check("the day close posted seven entries", close.ok, close.status);
    await until(
      "Ben's journal shows the seven entries",
      () =>
        ben
          .locator('[data-sheet-key$=":1:memo"]')
          .evaluateAll(
            (nodes) =>
              nodes.filter((node) =>
                /^Close \d$/u.test(node.textContent.trim()),
              ).length,
          ),
      (count) => count === 7,
    );
    await ben.waitForTimeout(800);
    check(
      "seven signals make one read of the month",
      benReads.month - readsBefore === 1,
      { reads: benReads.month - readsBefore },
    );
    check(
      "Ben's typed edit stays through the read",
      await ben.locator(".books-reason").isVisible(),
    );
    const barAfter = await ben
      .locator(".sheet-bar-coord")
      .first()
      .textContent();
    check(
      "Ben's bar still names his row after the read",
      barBefore.includes("#") && barAfter === barBefore,
      {
        barBefore,
        barAfter,
      },
    );

    // 6. Aiko edits the same entry and saves first.
    await aiko.locator(`[data-sheet-key="${memoKey}"]`).dblclick();
    await aiko.locator(".books-reason").fill("The bill was split");
    await ben.locator(`[data-sheet-key="${memoKey}"]`).scrollIntoViewIfNeeded();
    await until(
      "Ben sees that Aiko edits the entry",
      () => marksOn(ben),
      (marks) =>
        marks.some(
          (each) => each.group && each.tag === "Owner edits this entry",
        ),
    );
    await aiko.getByRole("button", { name: "Save changes" }).click();
    await aiko
      .getByText("The correction is in the books.")
      .waitFor({ state: "visible" });
    await ben.locator(".books-reason").fill("A typo in the memo");
    await ben.getByRole("button", { name: "Save changes" }).click();
    const refusal = await until(
      "Ben's page says who changed the entry",
      () =>
        ben
          .locator('.books-draft [role="alert"]')
          .textContent()
          .catch(() => ""),
      (text) => text.startsWith("Owner changed this entry."),
    );
    check("the refusal names the other person", true, refusal);
    check(
      "Ben's typed reason stays in the row",
      (await ben.locator(".books-reason").inputValue()) ===
        "A typo in the memo",
    );
    await ben.locator('.books-draft [role="alert"]').scrollIntoViewIfNeeded();
    await capture(ben, "books-stale-save-ben");

    // 7. The open ledger and a later month read again after a change.
    const post = (count, label, date) =>
      fetch(
        `${WORKER}/test/books/entries?organisation=${fixtures.organisationId}&user=${fixtures.users.Owner}&count=${count}&label=${label}${date === undefined ? "" : `&date=${date}`}`,
        { method: "POST" },
      );
    await ben
      .getByRole("group", { name: "Sheets of the books" })
      .getByRole("button", { name: /^Accounts/u })
      .click();
    await ben
      .locator('[data-sheet-key="trial:ordinary_deposits:account"] button')
      .click();
    const ledgerLines = () =>
      ben
        .locator(
          '[data-sheet-key^="ledger:ordinary_deposits:"][data-sheet-key$=":balance"]',
        )
        .count();
    const linesBefore = await until(
      "Ben's page shows the ledger of the bank account",
      ledgerLines,
      (count) => count > 0,
    );
    check("two entries posted", (await post(2, "Ledger")).ok);
    const linesAfter = await until(
      "Ben's open ledger shows the two entries with no reload",
      ledgerLines,
      (count) => count === linesBefore + 2,
    );
    check("the open ledger read again", true, { linesBefore, linesAfter });
    await capture(ben, "books-ledger-ben");
    await ben
      .getByRole("button", { name: "Back to the trial balance" })
      .click();
    const opening = () =>
      ben
        .locator('[data-sheet-key="trial:ordinary_deposits:opening"]')
        .textContent()
        .catch(() => "");
    const openingBefore = await until(
      "Ben's trial balance shows the opening of the bank account",
      opening,
      (text) => text.trim() !== "",
    );
    const lastMonth = new Date();
    lastMonth.setDate(1);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const earlier = `${lastMonth.toISOString().slice(0, 7)}-10`;
    check(
      "an entry of last month posted",
      (await post(1, "Earlier", earlier)).ok,
    );
    const openingAfter = await until(
      "the opening of this month changes with no reload",
      opening,
      (text) => text.trim() !== "" && text !== openingBefore,
    );
    check("a change of last month reads this month again", true, {
      openingBefore,
      openingAfter,
    });
    await capture(ben, "books-later-month-ben");
    return { result: "passed", checks, captures };
  } catch (error) {
    await capture(aiko, "books-failure-aiko").catch(() => {});
    await capture(ben, "books-failure-ben").catch(() => {});
    return { result: "failed", error: String(error), checks, captures };
  } finally {
    await benContext.close();
  }
};
