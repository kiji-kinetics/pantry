async (page) => {
  // Costs & margins with three people in one room, in real browsers against
  // a local Worker with its own D1 (Plan 111, phase 1). The sheet figures are
  // those of the Kitchen preview; the room, the sockets and the access checks
  // are the real ones.
  //
  // Aiko (the owner) has a wide window. Ben (an administrator) has a narrow
  // window, scrolled down. Mina is a viewer.
  //
  // 1. Alone in the room, Aiko's page sends no pointer frame.
  // 2. With Ben in the room, Aiko's pointer over a cell shows on the same
  //    cell of Ben's page, with her name and in her colour.
  // 3. Ben's pointer over a cell shows on the same cell of Aiko's page.
  // 4. Aiko selects a cell: Ben sees its border and her name tag.
  // 5. Mina shows as a chip on Aiko's page, with no cell. Her pointer over a
  //    cell shows on Aiko's page; over no cell, it does not.
  // 6. Aiko's window loses the focus: her pointer leaves Ben's page.
  // 7. Ben follows Aiko (Plan 111, phase 4). She opens the ingredients:
  //    his page opens them too. A key of Ben stops the follow.
  // 8. Aiko goes to the margins and points at no cell: Ben, on the
  //    ingredients, sees no pointer of hers.
  // 9. Aiko opens the lots drawer of an ingredient and selects its bulk
  //    minimum. Ben goes to her place from her chip: his page opens the
  //    same drawer. Her pointer on the field shows in his drawer.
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

  /** Signs a person in and opens the workbook on the Prices stage. */
  async function open(target, user, viewport, query) {
    const session = await target.request.post(
      `${WORKER}/test/session?user=${user}`,
    );
    if (!session.ok()) throw new Error(`Session failed for ${user}`);
    const frames = { pointer: 0, anchored: 0 };
    target.on("websocket", (socket) => {
      socket.on("framesent", (frame) => {
        const text = String(frame.payload);
        if (!text.includes('"pointer_update"')) return;
        frames.pointer += 1;
        if (text.includes('"anchor"')) frames.anchored += 1;
      });
    });
    await target.setViewportSize(viewport);
    await target.goto(
      `${PORTAL}/kitchen-preview.html?page=costs&organisation=${fixtures.organisationId}${query}`,
    );
    await target.locator('[data-surface-target="tab:margins"]').first().click();
    await target
      .locator('[data-sheet-row="0"][data-sheet-col="price"]')
      .waitFor({ state: "visible" });
    await target
      .locator('.sheet-people-status[data-sync-state="synced"]')
      .waitFor({ state: "attached" });
    return frames;
  }
  const peopleOn = (target) =>
    target.locator(".sheet-people .sheet-peer-avatar").count();
  /** The other people's pointers on a page: name, tip, colour, glide. */
  const pointersOn = (target) =>
    target.locator(".sheet-pointer:not([hidden])").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          name: node.querySelector(".sheet-pointer-name")?.textContent ?? "",
          // The tip of the arrow is 2 px inside the element.
          x: box.left + 2,
          y: box.top + 2,
          color: style.getPropertyValue("--peer-color").trim(),
          glide: style.transitionDuration,
          anchor: node.dataset.pointerAnchor ?? null,
        };
      }),
    );
  const cellRect = (target, key) =>
    target.locator(`[data-sheet-key="${key}"]`).evaluate((node) => {
      const box = node.getBoundingClientRect();
      return { left: box.left, top: box.top, width: box.width, height: box.height };
    });
  async function capture(target, name) {
    await target.screenshot({ path: `${artifacts}/${name}.png` });
    captures.push(`${name}.png`);
  }

  const aiko = page;
  const browser = page.context().browser();
  const benContext = await browser.newContext();
  const minaContext = await browser.newContext();
  const ben = await benContext.newPage();
  const mina = await minaContext.newPage();
  try {
    // 1. Alone: no pointer frame leaves the page.
    const aikoFrames = await open(
      aiko,
      "Owner",
      { width: 1440, height: 900 },
      "",
    );
    const key = await aiko
      .locator('[data-sheet-row="1"][data-sheet-col="price"]')
      .evaluate((node) => node.closest("[data-sheet-key]")?.dataset.sheetKey);
    check("a cell has a key that is the same on each screen", Boolean(key), key);
    const onAiko = await cellRect(aiko, key);
    for (let step = 0; step < 12; step += 1) {
      await aiko.mouse.move(300 + step * 20, 300 + step * 5);
      await aiko.waitForTimeout(60);
    }
    check("alone in the room, a page sends no pointer frame", aikoFrames.pointer === 0, aikoFrames);

    // 2. Ben joins with a narrow window, scrolled down.
    const benFrames = await open(ben, "Other", { width: 1024, height: 640 }, "");
    await ben.evaluate(() => window.scrollBy(0, 140));
    await until("both pages show two people", async () => [await peopleOn(aiko), await peopleOn(ben)], ([a, b]) => a === 2 && b === 2);
    const onBen = await cellRect(ben, key);
    check(
      "the cell is at a different place on each page",
      Math.abs(onAiko.left - onBen.left) > 20 || Math.abs(onAiko.top - onBen.top) > 20,
      { onAiko, onBen },
    );
    const share = { x: 0.3, y: 0.6 };
    await aiko.mouse.move(onAiko.left + 2, onAiko.top + 2);
    await aiko.mouse.move(
      onAiko.left + onAiko.width * share.x,
      onAiko.top + onAiko.height * share.y,
      { steps: 4 },
    );
    const seen = await until(
      "Ben sees Aiko's pointer on the cell",
      () => pointersOn(ben),
      (pointers) =>
        pointers.length === 1 &&
        pointers[0].anchor === key &&
        Math.abs(pointers[0].x - (onBen.left + onBen.width * share.x)) <= 3 &&
        Math.abs(pointers[0].y - (onBen.top + onBen.height * share.y)) <= 3,
    );
    check("the pointer has the name of its person", seen[0].name === "Owner", seen[0]);
    check("the pointer glides to each new place in 80 ms", seen[0].glide === "0.08s", seen[0]);
    check("a page sends the cell under the pointer", aikoFrames.anchored > 0, aikoFrames);
    await capture(aiko, "costs-pointer-aiko");
    await capture(ben, "costs-pointer-ben");

    // Ben scrolls: the pointer stays on its cell.
    await ben.evaluate(() => window.scrollBy(0, -60));
    const moved = await cellRect(ben, key);
    await until(
      "the pointer stays on its cell after a scroll",
      () => pointersOn(ben),
      (pointers) =>
        pointers.length === 1 &&
        Math.abs(pointers[0].y - (moved.top + moved.height * share.y)) <= 3,
    );

    // 3. Ben's pointer over the same cell.
    const benCell = await cellRect(ben, key);
    await ben.mouse.move(benCell.left + 4, benCell.top + 4);
    await ben.mouse.move(benCell.left + benCell.width / 2, benCell.top + benCell.height / 2, { steps: 3 });
    const benSeen = await until(
      "Aiko sees Ben's pointer on the cell",
      () => pointersOn(aiko),
      (pointers) => pointers.length === 1 && pointers[0].name === "Other" && pointers[0].anchor === key,
    );
    check("Ben's page sends the cell under his pointer", benFrames.anchored > 0, benFrames);
    check("two people have different colours", benSeen[0].color !== seen[0].color, { ben: benSeen[0].color, aiko: seen[0].color });

    // 4. Aiko selects the price cell.
    await aiko.locator('[data-sheet-row="1"][data-sheet-col="price"]').click();
    const mark = await until(
      "Ben sees the border and the name tag on the cell",
      () =>
        ben.locator(`[data-sheet-key="${key}"]`).evaluate((node) => ({
          marked: node.classList.contains("has-peer"),
          color: getComputedStyle(node).getPropertyValue("--peer-color").trim(),
          tag: node.querySelector(".sheet-cell-peer-tag")?.textContent ?? "",
        })),
      (state) => state.marked && state.tag === "Owner",
    );
    check("the cell mark has the colour of its person", mark.color === seen[0].color, mark);
    await capture(ben, "costs-cell-ben");

    // 5. Mina, a viewer, selects a cell: a chip, and no cell mark.
    await open(mina, "Member", { width: 1200, height: 800 }, "");
    await until("Aiko's page shows three people", () => peopleOn(aiko), (count) => count === 3);
    await mina.locator('[data-sheet-row="0"][data-sheet-col="price"]').click({ force: true });
    await mina.waitForTimeout(600);
    const marks = await aiko.locator(".sheet-cell.has-peer").count();
    check("a viewer shows as a chip, with no cell", marks === 0, marks);
    await capture(aiko, "costs-people-aiko");
    // A viewer has no place: a pointer that names a cell shows on that cell.
    const minaCell = await cellRect(mina, key);
    await mina.mouse.move(minaCell.left + 4, minaCell.top + 4);
    await mina.mouse.move(minaCell.left + minaCell.width / 2, minaCell.top + minaCell.height / 2, { steps: 3 });
    await until(
      "Aiko sees the viewer's pointer on the cell",
      () => pointersOn(aiko),
      (pointers) => pointers.some((pointer) => pointer.name === "Member" && pointer.anchor === key),
    );
    await mina.mouse.move(10, 10, { steps: 3 });
    await until(
      "a viewer's pointer over no cell does not show",
      () => pointersOn(aiko),
      (pointers) => !pointers.some((pointer) => pointer.name === "Member"),
      3_000,
    );

    // 6. Aiko's window loses the focus.
    await aiko.mouse.move(onAiko.left + 10, onAiko.top + 10, { steps: 2 });
    await until("Ben sees the pointer again", () => pointersOn(ben), (pointers) => pointers.some((pointer) => pointer.name === "Owner"));
    await aiko.evaluate(() => window.dispatchEvent(new Event("blur")));
    await until(
      "the pointer hides when its window loses the focus",
      () => pointersOn(ben),
      (pointers) => !pointers.some((pointer) => pointer.name === "Owner"),
      3_000,
    );

    // 7. Ben follows Aiko; she opens the ingredients.
    await ben.mouse.move(400, 300);
    await ben.mouse.wheel(0, -3000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const chip = ben.locator('.sheet-people button.sheet-peer-avatar[aria-label^="Owner"]');
    const box = await chip.boundingBox();
    await ben.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await ben.getByRole("menuitem", { name: "Follow Owner" }).click();
    await ben.locator(".sheet-follow-tag").waitFor({ state: "visible" });
    await aiko.locator('[data-surface-target="tab:supplies"]').first().click();
    await until(
      "Ben's page opens the sheet that Aiko opened",
      () =>
        ben
          .locator('[data-surface-target="tab:supplies"]')
          .first()
          .getAttribute("aria-selected"),
      (selected) => selected === "true",
    );
    await capture(ben, "costs-follow-ben");
    await ben.keyboard.press("Shift");
    await ben.locator(".sheet-follow-tag").waitFor({ state: "detached" });
    check("a key of the follower stops the follow", true);

    // 8. A pointer over no cell: on the same sheet it shows, on another
    //    sheet it does not.
    const pointAtStrip = async () => {
      const strip = await aiko.locator(".costs-chain").boundingBox();
      await aiko.mouse.move(strip.x + strip.width * 0.5, strip.y + 6);
      await aiko.mouse.move(strip.x + strip.width * 0.55, strip.y + 10, { steps: 4 });
    };
    await pointAtStrip();
    await until(
      "on the same sheet, Ben sees Aiko's pointer over no cell",
      () => pointersOn(ben),
      (pointers) => pointers.some((pointer) => pointer.name === "Owner" && pointer.anchor === null),
    );
    await aiko.locator('[data-surface-target="tab:margins"]').first().click();
    await aiko.waitForTimeout(400);
    await pointAtStrip();
    await until(
      "on another sheet, Ben sees no pointer of Aiko over no cell",
      () => pointersOn(ben),
      (pointers) => !pointers.some((pointer) => pointer.name === "Owner"),
      3_000,
    );
    await ben.waitForTimeout(800);
    check(
      "a pointer of another sheet does not show",
      !(await pointersOn(ben)).some((pointer) => pointer.name === "Owner"),
      await pointersOn(ben),
    );

    // 9. The lots drawer: Ben goes to Aiko's place in it.
    await aiko.locator('[data-surface-target="tab:supplies"]').first().click();
    await aiko.locator('[data-sheet-col="tier"]').first().click();
    const bulk = aiko.locator('dialog[open] [data-sheet-key$=":bulkMin7dQuantity"]');
    await bulk.waitFor({ state: "visible" });
    const bulkKey = await bulk.getAttribute("data-sheet-key");
    await bulk.locator("input").click();
    await ben.mouse.move(400, 300);
    await ben.mouse.wheel(0, -3000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await until(
      "Ben's chip shows Aiko on the ingredients",
      () => chip.getAttribute("aria-label"),
      (label) => label?.startsWith("Owner ·") ?? false,
    );
    const chipBox = await chip.boundingBox();
    await ben.mouse.click(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
    await ben.getByRole("menuitem", { name: /^Go to /u }).click();
    const benBulk = ben.locator(`dialog[open] [data-sheet-key="${bulkKey}"]`);
    await benBulk.waitFor({ state: "visible" });
    check("Ben's page opens the drawer of Aiko's cell", true, bulkKey);
    await ben.waitForTimeout(800);
    const menus = await ben.locator('[role="menu"]').evaluateAll((nodes) =>
      nodes.filter((node) => node.getBoundingClientRect().width > 0).length,
    );
    check("the menu of the chip closes after the jump", menus === 0, menus);
    const aikoBulk = await cellRect(aiko, bulkKey);
    await aiko.mouse.move(aikoBulk.left + 4, aikoBulk.top + 4);
    await aiko.mouse.move(aikoBulk.left + aikoBulk.width / 2, aikoBulk.top + aikoBulk.height / 2, { steps: 4 });
    const inDrawer = await until(
      "Ben sees Aiko's pointer in his drawer",
      () =>
        ben.locator("dialog[open] .sheet-pointer:not([hidden])").evaluateAll((nodes) =>
          nodes.map((node) => ({
            name: node.querySelector(".sheet-pointer-name")?.textContent ?? "",
            anchor: node.dataset.pointerAnchor ?? null,
          })),
        ),
      (pointers) => pointers.some((pointer) => pointer.name === "Owner" && pointer.anchor === bulkKey),
    );
    check("the pointer in the drawer names the field", true, inDrawer);
    await capture(ben, "costs-drawer-ben");
    return { result: "passed", checks, captures, frames: { aiko: aikoFrames, ben: benFrames } };
  } catch (error) {
    await capture(aiko, "failed-aiko").catch(() => {});
    await capture(ben, "failed-ben").catch(() => {});
    return { result: "failed", error: String(error), checks, captures };
  } finally {
    await benContext.close();
    await minaContext.close();
  }
};
