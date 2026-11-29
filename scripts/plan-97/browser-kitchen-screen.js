async (page) => {
  // The kitchen screen in a browser (Plan 97, phase 1).
  //
  // The page is the Portal's order queue. This browser answers the control
  // routes with the shapes of the Pantry Worker and records each move that the
  // page sends; the E2E journey workers/platform/tests/e2e/order-queue.test.ts
  // proves the server side. This one proves what a person sees and what one
  // touch sends.
  const URL = "http://127.0.0.1:3197/order-queue-preview.html";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const ago = (minutes) =>
    new Date(Date.now() - minutes * 60_000).toISOString();
  const line = (quantity, title, ...modifiers) => ({
    quantity,
    title,
    modifiers,
  });
  const order = (code, minutes, lines, more = {}) => ({
    fulfillmentId: `pickup_${code}`,
    orderId: `order_${code}`,
    code,
    channel: "online",
    stage: "preparing",
    since: ago(minutes),
    placedAt: ago(minutes),
    expectedBy: ago(minutes - 8),
    pickupChosen: false,
    preparation: "not_started",
    lines,
    ...more,
  });
  const ready = (code) =>
    order(code, 3, [line(1, "Latte")], {
      stage: "ready",
      preparation: "completed",
    });

  let entries = [];
  let moves = [];
  let connected = true;
  let refuse = null;
  const reset = () => {
    moves = [];
    connected = true;
    refuse = null;
    entries = [
      order("K-204", 9, [
        line(1, "Flat white", "Oat milk"),
        line(2, "Sesame financier", "Warm"),
      ]),
      order("F-062", 6, [
        line(2, "Latte", "Iced", "Less ice"),
        line(1, "Pour over"),
        line(1, "Brown butter financier"),
        line(2, "Oolong financier", "Warm"),
        line(1, "Hot chocolate"),
      ]),
      order("B-718", 4, [line(1, "Americano")]),
      order("T-390", 4, [line(6, "Brown butter financier", "Gift box")]),
      order("M-551", 2, [line(1, "Latte", "Oat milk"), line(1, "Latte")]),
      order("D-127", 1, [
        line(1, "Matcha latte", "No sugar"),
        line(1, "Pineapple financier"),
      ]),
      order("R-866", 0, [line(1, "Espresso"), line(1, "Iced tea")]),
      ready("A-315"),
      ready("H-048"),
      ready("S-973"),
    ];
  };
  const context = page.context();
  await context.addCookies([
    { name: "pantry_csrf", value: "journey", url: "http://127.0.0.1:3197" },
  ]);
  const json = (route, body, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  await context.route("**/v1/control/**", async (route) => {
    if (!connected) return route.abort();
    const request = route.request();
    const path = request.url();
    if (path.includes("/commerce/sold-out"))
      return json(route, { ok: true, items: [] });
    const move = /order-queue\/([^/]+)\/advance$/u.exec(path);
    if (move === null) return json(route, { ok: true, entries });
    const id = decodeURIComponent(move[1]);
    const { action } = request.postDataJSON();
    moves.push(`${action} ${id.replace("pickup_", "")}`);
    if (refuse !== null) {
      const error = refuse;
      refuse = null;
      entries = entries.filter((entry) => entry.fulfillmentId !== id);
      return json(route, { ok: false, error }, 409);
    }
    entries =
      action === "hand_over"
        ? entries.filter((entry) => entry.fulfillmentId !== id)
        : entries.map((entry) =>
            entry.fulfillmentId === id
              ? { ...entry, stage: "ready", since: new Date().toISOString() }
              : entry,
          );
    return json(route, { ok: true, action });
  });
  await context.addInitScript(() => {
    globalThis.journeyNotes = 0;
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function count() {
      globalThis.journeyNotes += 1;
      return create.call(this);
    };
  });

  const errors = [];
  const proved = [];
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    proved.push(message);
  };
  const watch = (target) =>
    target.on("pageerror", (error) => errors.push(String(error)));
  watch(page);
  const size = { width: 1180, height: 820 };
  await page.setViewportSize(size);
  let screen = page;
  const ticket = (code) =>
    screen.locator(`.kitchen-ticket[data-code="${code}"]`);
  const button = (name) =>
    screen
      .locator(".kitchen-dialog")
      .getByRole("button", { name, exact: true });
  const codes = () =>
    screen
      .locator(".kitchen-ticket")
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.code));
  const shot = async (name) => {
    for (const theme of ["light", "dark"]) {
      await screen.evaluate((value) => {
        document.documentElement.dataset.portalTheme = value;
      }, theme);
      // A button changes its colour over 150 ms.
      await screen.waitForTimeout(250);
      await screen.screenshot({ path: `${ARTIFACTS}/${name}-${theme}.png` });
    }
    await screen.evaluate(
      () => delete document.documentElement.dataset.portalTheme,
    );
  };
  const open = async () => {
    await screen.goto(`${URL}?view=kitchen`);
    await button("Start").click();
    await ticket("B-718").waitFor();
  };
  const settle = (ms) => screen.waitForTimeout(ms);

  // 1. From the list to the tickets.
  reset();
  await page.goto(URL);
  await page.getByText("To prepare").waitFor();
  await shot("list");
  await page.getByRole("link", { name: "Kitchen screen" }).click();
  await button("Start").waitFor();
  await shot("start");
  await button("5 minutes").click();
  await button("Start").click();
  await ticket("K-204").waitFor();
  check(
    (await ticket("F-062").getAttribute("data-late")) !== null,
    "with 5 minutes, an order of 6 minutes is late",
  );
  await page.reload();
  check(
    (await button("5 minutes").getAttribute("aria-pressed")) === "true",
    "the late choice stays on the tablet",
  );
  await button("8 minutes").click();
  await button("Start").click();
  await ticket("K-204").waitFor();
  check(
    (await codes()).join(" ") === "K-204 F-062 B-718 T-390 M-551 D-127 R-866",
    "the oldest order is first",
  );
  check(
    (await ticket("K-204").getAttribute("data-late")) !== null &&
      (await ticket("K-204").innerText()).includes("9 min, late"),
    "a late order says late",
  );
  check(
    (await ticket("F-062").getAttribute("data-late")) === null,
    "an order of 6 minutes is not late",
  );
  await shot("orders");
  const fit = await page.evaluate(() => {
    const board = document
      .querySelector(".kitchen-tickets")
      .getBoundingClientRect();
    const lists = [...document.querySelectorAll(".kitchen-lines")];
    const tickets = [...document.querySelectorAll(".kitchen-ticket")];
    const buttons = [...document.querySelectorAll(".kitchen-screen button")];
    const texts = [
      ...document.querySelectorAll(
        ".kitchen-screen :is(span, b, strong, button, li, h1)",
      ),
    ];
    return {
      rows: tickets.map(
        (item) =>
          `${item.dataset.code} ${item.style.gridRow} ${Math.round(item.getBoundingClientRect().height)}`,
      ),
      small: texts
        .filter(
          (item) =>
            item.textContent.trim() !== "" &&
            Number.parseFloat(getComputedStyle(item).fontSize) < 19,
        )
        .map((item) => item.outerHTML.slice(0, 80)),
      cut: lists.filter((list) => list.scrollHeight > list.clientHeight + 1)
        .length,
      outside: tickets.filter(
        (item) => item.getBoundingClientRect().bottom > board.bottom + 1,
      ).length,
      lowest: Math.min(
        ...buttons.map((item) => item.getBoundingClientRect().height),
      ),
      ready: Math.min(
        ...[...document.querySelectorAll(".kitchen-ticket button")].map(
          (item) => item.getBoundingClientRect().height,
        ),
      ),
      text: Math.min(
        ...texts
          .filter((item) => item.textContent.trim() !== "")
          .map((item) => Number.parseFloat(getComputedStyle(item).fontSize)),
      ),
    };
  });
  check(
    fit.cut === 0 && fit.outside === 0,
    `seven orders show with no scroll and no cut line ${JSON.stringify(fit)}`,
  );
  check(
    fit.lowest >= 44 && fit.ready >= 64 && fit.text >= 19,
    "each button and each text has its size",
  );
  check(
    await page.evaluate(() => {
      const ticketButton = document.querySelector(".kitchen-ticket button");
      const box = ticketButton.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return top !== null && ticketButton.contains(top);
    }),
    "the tickets are in front, also on the full screen",
  );
  check(
    await page.evaluate(
      () => document.fullscreenElement?.className === "kitchen-screen",
    ),
    "Start takes the full screen",
  );
  check(moves.length === 0, "to look at the orders sends nothing");

  // 2. Undo sends nothing.
  await button("Ready, K-204").click();
  await button("Undo").waitFor();
  check(!(await codes()).includes("K-204"), "an order leaves after Ready");
  check(moves.length === 0, "Ready sends nothing yet");
  await shot("undo");
  await button("Undo").click();
  check(
    (await codes())[0] === "K-204",
    "Undo puts the order back in its place",
  );
  await settle(5_600);
  check(moves.length === 0, "Undo sends nothing, also after its time");

  // 3. A double tap finishes one order. T-390 takes the place of B-718, with its
  //    button under the same finger.
  const before = await button("Ready, B-718").boundingBox();
  await page.mouse.dblclick(
    before.x + before.width / 2,
    before.y + before.height / 2,
    { delay: 60 },
  );
  await settle(500);
  const after = await button("Ready, T-390").boundingBox();
  check(
    Math.abs(after.x - before.x) < 2 && Math.abs(after.y - before.y) < 2,
    "the next order takes the place of the one that left",
  );
  await settle(5_100);
  check(
    moves.join(",") === "ready B-718",
    `a double tap moves one order: ${moves.join(",")}`,
  );
  check((await codes()).length === 6, "the order that took its place stays");
  await button("Hand over B-718").waitFor();

  // 4. The next move sends the one before it, and one at a time can be undone.
  await button("Ready, K-204").click();
  await settle(500);
  await button("Ready, T-390").click();
  await settle(300);
  check(
    moves.join(",") === "ready B-718,ready K-204",
    "the next move sends the one before it at once",
  );
  await button("Undo").click();
  check(
    (await codes()).includes("T-390") && !(await codes()).includes("K-204"),
    "Undo takes back the last move only",
  );

  // 5. Hand over, with the same undo.
  await settle(500);
  await button("Hand over A-315").click();
  check(
    await page.getByText("A-315 handed over").isVisible(),
    "a hand-over says which order",
  );
  await settle(5_600);
  check(
    moves.at(-1) === "hand_over A-315",
    "a hand-over is sent after the undo time",
  );

  // 6. Two new orders in one read: one sound, two marks.
  const notes = await page.evaluate(() => globalThis.journeyNotes);
  entries = [
    ...entries,
    order("Z-101", 0, [line(1, "Flat white")]),
    order("Z-102", 0, [line(2, "Latte", "Oat milk")]),
  ];
  await ticket("Z-102").waitFor();
  check(
    (await ticket("Z-101").getAttribute("data-new")) !== null &&
      (await ticket("Z-102").getAttribute("data-new")) !== null,
    "a new order says New",
  );
  check(
    (await page.evaluate(() => globalThis.journeyNotes)) - notes === 2,
    "two new orders make one sound of two notes",
  );
  await shot("new");
  await ticket("Z-101").getByText("Flat white").click();
  check(
    (await ticket("Z-101").getAttribute("data-new")) === null &&
      (await ticket("Z-102").getAttribute("data-new")) !== null,
    "a touch ends New for that order only",
  );

  // 7. A time that the buyer chose, and an order with many lines.
  const at = new Date(Date.now() + 45 * 60_000);
  entries = [
    ...entries,
    order("C-300", 300, [line(1, "Birthday cake")], {
      pickupChosen: true,
      expectedBy: at.toISOString(),
    }),
    order(
      "L-015",
      0,
      Array.from({ length: 12 }, (_, index) =>
        line(1, `Financier ${index + 1}`, "Gift box"),
      ),
    ),
  ];
  await ticket("C-300").waitFor();
  await settle(300);
  check(
    (await ticket("C-300").innerText()).includes("New. For ") &&
      (await ticket("C-300").getAttribute("data-late")) === null,
    "an order for a later time is not late",
  );
  check(
    await ticket("L-015")
      .locator(".kitchen-lines")
      .evaluate((list) => list.scrollHeight <= list.clientHeight + 1),
    "a ticket with twelve lines shows each line",
  );
  await ticket("L-015").scrollIntoViewIfNeeded();
  await shot("many-lines");

  // 8. Another tablet handed the order over during the undo.
  refuse = "order_queue_changed";
  await button("Ready, T-390").click();
  await page.getByText("Another screen moved this order.").waitFor();
  check(
    !(await codes()).includes("T-390"),
    "an order that another screen moved is gone, and the screen says so",
  );
  await shot("refused");
  await button("Close").click();

  // 9. No connection: the orders stay, the buttons are off, nothing waits.
  const sent = moves.length;
  connected = false;
  await settle(9_000);
  await button("Ready, M-551").click();
  await page.getByText(/^No connection since/u).waitFor();
  await page.getByText("No connection. This order did not move.").waitFor();
  check(
    (await codes()).includes("M-551") && moves.length === sent,
    "a move that cannot be sent is dropped, and its order comes back",
  );
  check(
    await button("Ready, M-551").isDisabled(),
    "with no connection the buttons are off",
  );
  await shot("offline");
  connected = true;
  await page.getByText(/^No connection since/u).waitFor({ state: "hidden" });
  await settle(5_600);
  check(
    moves.length === sent,
    "the dropped move is not sent when the connection comes back",
  );

  // 10. The way back sends a held move; a closed page sends nothing.
  await button("Close").click();
  await button("Ready, M-551").click();
  await button("Set up").click();
  await button("Back to the order queue").click();
  await page.getByText("To prepare").waitFor();
  await settle(300);
  check(
    moves.at(-1) === "ready M-551",
    "the way back to the list sends the move at once",
  );
  check(
    !page.url().includes("view=kitchen"),
    "the list has its own address again",
  );
  check(
    await page.evaluate(() => document.fullscreenElement === null),
    "the list is not on the full screen",
  );
  reset();
  await page.goto(URL);
  await page.getByRole("link", { name: "Kitchen screen" }).click();
  await button("Start").click();
  await button("Ready, K-204").click();
  await button("Undo").waitFor();
  await page.goBack();
  await page.getByText("To prepare").waitFor();
  await settle(5_600);
  check(moves.length === 0, "the back button of the browser drops a held move");
  screen = await context.newPage();
  watch(screen);
  await screen.setViewportSize(size);
  await open();
  await button("Ready, K-204").click();
  await button("Undo").waitFor();
  await screen.close();
  screen = page;
  await settle(5_600);
  check(moves.length === 0, "a closed page sends nothing");

  // 11. No order.
  entries = [];
  await page.goto(`${URL}?view=kitchen`);
  await button("Start").click();
  await page.getByText("No open orders").waitFor();
  await shot("empty");
  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved };
};
