async (page) => {
  // The Recipes page with two people, in real browsers against a local
  // Worker with its own D1 (Plan 111, phase 3). The recipes are the example
  // recipes of the Kitchen preview; the room is the real one.
  //
  // Aiko (the owner) has a wide window. Ben (an administrator) has a narrow
  // window.
  //
  // 1. Each page shows both people.
  // 2. Both open the same recipe. Aiko selects a quantity: Ben sees the mark
  //    with her name on the same cell. She selects a read-only cell, the cost
  //    or the share of a line: Ben sees that mark too.
  // 3. Aiko's pointer over a cell shows on the same cell of Ben's page.
  // 4. Ben types a quantity. Aiko saves a new revision: Ben's page shows
  //    "Owner saved a new revision of …" with Load it, and his typed
  //    quantity stays. Load it keeps it too.
  // 5. Ben closes his sheet and goes to Aiko's place from her chip: his page
  //    opens her recipe and shows her cell.
  // 6. Ben follows Aiko. She opens another recipe: his page opens it too.
  //    Ben presses Escape: the follow stops.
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

  /** Signs a person in and opens the Recipes page. */
  async function open(target, user, viewport) {
    const session = await target.request.post(
      `${WORKER}/test/session?user=${user}`,
    );
    if (!session.ok()) throw new Error(`Session failed for ${user}`);
    await target.setViewportSize(viewport);
    await target.goto(
      `${PORTAL}/kitchen-preview.html?page=recipes&organisation=${fixtures.organisationId}`,
    );
    await target
      .locator(".recipe-list-item")
      .first()
      .waitFor({ state: "visible" });
    await target
      .locator('.sheet-people-status[data-sync-state="synced"]')
      .waitFor({ state: "attached" });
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
    // 1. Both people open the Recipes page.
    await open(aiko, "Owner", { width: 1440, height: 900 });
    await open(ben, "Other", { width: 1100, height: 700 });
    await until(
      "both pages show two people",
      async () => [await peopleOn(aiko), await peopleOn(ben)],
      ([a, b]) => a === 2 && b === 2,
    );

    // 2. Both open the first recipe; Aiko selects its first quantity.
    const row = aiko.locator(".recipe-list-item").first();
    const panel = await row.getAttribute("aria-controls");
    const recipeId = panel.replace(/^recipe-sheet-/u, "");
    await row.click();
    await ben.locator(`[aria-controls="${panel}"]`).click();
    const quantities = aiko.locator('[data-sheet-key$=":quantity"]');
    await quantities.first().waitFor({ state: "visible" });
    const first = await quantities.first().getAttribute("data-sheet-key");
    const second = await quantities.nth(1).getAttribute("data-sheet-key");
    await aiko.locator(`[data-sheet-key="${first}"]`).focus();
    await ben.locator(`[data-sheet-key="${first}"]`).scrollIntoViewIfNeeded();
    const mark = await until(
      "Ben sees Aiko's cell",
      () => marksOn(ben),
      (marks) =>
        marks.some((each) => each.key === first && each.tag === "Owner"),
    );
    const markCell = await cellRect(ben, first);
    const markOf = mark.find((each) => each.key === first);
    check(
      "the mark covers the same cell on Ben's page",
      markOf.left <= markCell.left + 2 &&
        markOf.top <= markCell.top + 2 &&
        markOf.left + markOf.width >= markCell.left + markCell.width - 2,
      { markOf, markCell },
    );
    // A read-only cell of the same line: its cost, else its share.
    const firstLine = first.slice(0, -":quantity".length);
    const readOnly = aiko
      .locator(
        `[data-sheet-key="${firstLine}:cost"], [data-sheet-key="${firstLine}:share"]`,
      )
      .first();
    await readOnly.waitFor({ state: "visible" });
    const readOnlyKey = await readOnly.getAttribute("data-sheet-key");
    await readOnly.click();
    await ben
      .locator(`[data-sheet-key="${readOnlyKey}"]`)
      .scrollIntoViewIfNeeded();
    await until(
      "Ben sees Aiko's read-only cell",
      () => marksOn(ben),
      (marks) =>
        marks.some((each) => each.key === readOnlyKey && each.tag === "Owner"),
    );
    await capture(ben, "recipes-read-only-mark-ben");
    // Back to the quantity, as the steps below expect.
    await aiko.locator(`[data-sheet-key="${first}"]`).focus();
    await until(
      "Ben sees Aiko's quantity again",
      () => marksOn(ben),
      (marks) => marks.some((each) => each.key === first && each.tag === "Owner"),
    );

    // 3. Aiko's pointer over the second quantity.
    const onAiko = await cellRect(aiko, second);
    const onBen = await cellRect(ben, second);
    check(
      "the cell is at a different place on each page",
      Math.abs(onAiko.left - onBen.left) > 20 ||
        Math.abs(onAiko.top - onBen.top) > 20 ||
        Math.abs(onAiko.width - onBen.width) > 20,
      { onAiko, onBen },
    );
    await aiko.mouse.move(onAiko.left + 2, onAiko.top + 2);
    await aiko.mouse.move(
      onAiko.left + onAiko.width * 0.4,
      onAiko.top + onAiko.height * 0.5,
      { steps: 4 },
    );
    // The pointer glides to its place: the check waits until it is there.
    const onCell = (each) =>
      each.anchor === second &&
      each.x >= onBen.left - 2 &&
      each.x <= onBen.left + onBen.width + 2 &&
      each.y >= onBen.top - 2 &&
      each.y <= onBen.top + onBen.height + 2;
    const seen = await until(
      "Ben sees Aiko's pointer on the same cell",
      () => pointersOn(ben),
      (pointers) => pointers.some(onCell),
    );
    const pointer = seen.find(onCell);
    check(
      "the pointer is on the same cell of Ben's page, with Aiko's name",
      pointer.name === "Owner",
      { pointer, onBen },
    );
    await capture(ben, "recipes-pointer-ben");

    // 4. Ben types a quantity; Aiko saves a new revision.
    const typed = ben.locator(`[data-sheet-key="${second}"]`);
    await typed.fill("987");
    await ben.getByText("Not saved").first().waitFor({ state: "visible" });
    const signal = await ben.request.post(
      `${WORKER}/test/recipes/changed?organisation=${fixtures.organisationId}&user=${fixtures.users.Owner}&recipe=${recipeId}`,
    );
    check("the save signal went to the room", signal.status() === 204);
    const line = await until(
      "Ben sees the new revision",
      () =>
        ben
          .locator(".recipes-revision")
          .textContent()
          .catch(() => ""),
      (text) => text.startsWith("Owner saved a new revision of "),
    );
    check("the line names Aiko and the recipe", true, line);
    check("Ben's typed quantity stays", (await typed.inputValue()) === "987");
    // The line moved the sheet down: the mark of Aiko's cell moved with it.
    const movedCell = await cellRect(ben, first);
    const moved = await until(
      "the mark follows its cell after the line",
      () => marksOn(ben),
      (marks) =>
        marks.some(
          (each) =>
            each.key === first &&
            Math.abs(each.top - movedCell.top) <= 4 &&
            Math.abs(each.left - movedCell.left) <= 4,
        ),
      3_000,
    );
    check("the mark is on its cell after the line", true, {
      mark: moved.find((each) => each.key === first),
      movedCell,
    });
    await capture(ben, "recipes-revision-ben");
    await ben.getByRole("button", { name: "Load it" }).click();
    await ben.locator(".recipes-revision").waitFor({ state: "detached" });
    check(
      "Load it keeps Ben's typed quantity",
      (await ben.locator(`[data-sheet-key="${second}"]`).inputValue()) ===
        "987",
    );

    // 5. Ben closes his sheet and goes to Aiko's place from her chip.
    await ben
      .getByRole("button", { name: "Discard" })
      .first()
      .click()
      .catch(() => {});
    await ben.locator(`[aria-controls="${panel}"]`).click();
    await until(
      "Ben's sheet is closed",
      () => ben.locator(`#${panel}`).count(),
      (count) => count === 0,
    );
    await aiko.locator(`[data-sheet-key="${first}"]`).focus();
    const chip = ben.locator(".sheet-peer-avatar.is-clickable").first();
    await chip.click();
    await ben.getByRole("menuitem", { name: /^Go to / }).click();
    await ben
      .locator(`[data-sheet-key="${first}"]`)
      .waitFor({ state: "visible" });
    check("Ben's page opened Aiko's recipe from her chip", true, recipeId);
    await capture(ben, "recipes-jump-ben");

    // 6. Ben follows Aiko; she opens the second recipe. (The chips are at
    //    the top of the page: Ben scrolls up to them first.)
    await ben.mouse.move(500, 400);
    await ben.mouse.wheel(0, -3000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // A press and a release where the chip is, as a person clicks it.
    const box = await chip.boundingBox();
    await ben.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await ben.getByRole("menuitem", { name: "Follow Owner" }).click();
    await ben.locator(".sheet-follow-tag").waitFor({ state: "visible" });
    await until(
      "the menu closes after Follow",
      () => ben.locator('[role="menu"]').count(),
      (count) => count === 0,
      3_000,
    );
    const next = aiko.locator(".recipe-list-item").nth(1);
    const nextPanel = await next.getAttribute("aria-controls");
    await next.click();
    await aiko
      .locator(`#${nextPanel} [data-sheet-key$=":quantity"]`)
      .first()
      .click();
    await ben.locator(`#${nextPanel}`).waitFor({ state: "visible" });
    check("Ben's page opened the recipe that Aiko opened", true, nextPanel);
    check(
      "no chip menu stays open on Ben's page",
      (await ben.locator('[role="menu"]').count()) === 0,
      await ben
        .locator('[role="menu"]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.outerHTML.slice(0, 300)),
        ),
    );
    await capture(ben, "recipes-follow-ben");
    await ben.keyboard.press("Escape");
    await ben.locator(".sheet-follow-tag").waitFor({ state: "detached" });
    check("Escape stops the follow", true);
    return { result: "passed", checks, captures };
  } catch (error) {
    await capture(aiko, "recipes-failure-aiko").catch(() => {});
    await capture(ben, "recipes-failure-ben").catch(() => {});
    return { result: "failed", error: String(error), checks, captures };
  } finally {
    await benContext.close();
  }
};
