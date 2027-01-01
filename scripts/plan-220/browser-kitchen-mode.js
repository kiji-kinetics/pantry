async (page) => {
  const URL = "http://127.0.0.1:3198/home-preview.html";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const words = (en) => ({ en, ja: en });
  const fact = (label, after, more = {}) => ({
    label: words(label),
    before: null,
    after,
    ...more,
  });
  const decision = (order, title, level, minutes, facts, subject) => ({
    kind: "operation",
    id: `dec_${String(order).padStart(32, "0")}`,
    operation: `journey.step_${order}`,
    title: words(title),
    ...(subject === undefined ? {} : { subject }),
    facts,
    level,
    spokenYes: level < 3 ? "shop" : null,
    heardBy: "shop",
    digest: `digest_${order}`,
    caseId: null,
    createdAt: Date.now() - order * 1_000,
    expiresAt: Date.now() + minutes * 60_000,
  });
  const soldOut = decision(1, "Mark an item as sold out", 1, 20, [
    fact("Item", "Chicken pie"),
  ]);
  const discount = decision(2, "Create a discount", 2, 10, [
    fact("Code", "MATCHA20"),
  ]);
  const board = decision(3, "Publish a menu board", 2, 30, [
    fact("Board", "Winter counter", { written: true }),
  ]);
  const stop = decision(4, "Stop a discount", 3, 40, [
    fact("Code", "SPRING10"),
  ]);
  const bakeLevel = (order, id, name) =>
    decision(
      order,
      "Set a counter stock level",
      2,
      30,
      [
        fact("Product", name, { before: name, written: true }),
        fact("Counter level", words("60 pieces"), {
          before: words("48 pieces"),
        }),
      ],
      { type: "bake_level", id },
    );
  const financier = bakeLevel(5, "item_brown_butter", "Brown butter financier");
  const noPicture = bakeLevel(6, "item_matcha", "Matcha financier");

  let waiting = [];
  let valueChanged = false;
  let undoFails = false;
  const undone = {
    [discount.id]: "The discount is off.",
    [financier.id]: "The counter level is 48 pieces now.",
  };
  const sent = [];
  let reads = 0;
  const sockets = new Set();
  const signal = () => {
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: "decisions_changed" }));
  };
  const context = page.context();
  const json = (route, body, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  await context.route(/financier_matcha/u, (route) =>
    route.request().resourceType() === "image"
      ? route.abort()
      : route.continue(),
  );
  await context.routeWebSocket(/\/decisions\/socket$/u, (socket) => {
    sockets.add(socket);
    socket.onClose(() => sockets.delete(socket));
  });
  await context.route(/\/decisions$/u, (route) => {
    reads += 1;
    return json(route, { decisions: waiting });
  });
  await context.route(
    /\/operation-decisions\/[^/]+\/(allow|refuse|undo)$/u,
    (route) => {
      const [, id, answer] =
        /\/operation-decisions\/([^/]+)\/(allow|refuse|undo)$/u.exec(
          route.request().url(),
        );
      if (answer === "undo") {
        sent.push(`undo ${Number(id.slice(4))}`);
        if (!undoFails)
          return json(route, { ok: true, said: words(undone[id]) });
        undoFails = false;
        return json(
          route,
          {
            ok: false,
            error: "operation_undo_ended",
            words: words("This cannot be undone here now."),
          },
          409,
        );
      }
      const { digest } = route.request().postDataJSON();
      sent.push(`${answer} ${Number(id.slice(4))} ${digest}`);
      if (valueChanged) {
        valueChanged = false;
        waiting = waiting.map((each) =>
          each.id === id ? { ...each, digest: `${each.digest}_new` } : each,
        );
        return json(
          route,
          {
            ok: false,
            error: "operation_values_changed",
            words: words("A value changed. Look at the card again."),
          },
          409,
        );
      }
      waiting = waiting.filter((each) => each.id !== id);
      return json(
        route,
        answer === "allow"
          ? {
              ok: true,
              said: words(
                id === financier.id
                  ? "The counter level is 60 pieces now."
                  : "The discount works now.",
              ),
              undo: id in undone,
            }
          : { ok: true, state: "denied" },
      );
    },
  );
  await context.addInitScript(() => {
    const network = window.fetch.bind(window);
    let preview = network;
    Object.defineProperty(window, "fetch", {
      configurable: true,
      get: () => (input, init) => {
        const url = String(input instanceof Request ? input.url : input);
        return /\/decisions$|\/operation-decisions\//u.test(url)
          ? network(input, init)
          : preview(input, init);
      },
      set: (next) => {
        preview = next;
      },
    });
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
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 1194, height: 834 });
  const wall = page.locator(".kitchen-mode");
  const button = (name) => wall.getByRole("button", { name, exact: true });
  const headlineIs = (text) =>
    wall
      .locator("h1")
      .filter({ hasText: text })
      .waitFor({ timeout: 5_000 })
      .then(
        () => true,
        () => false,
      );
  const status = () => wall.locator(".kitchen-mode-status").innerText();
  const view = (name) =>
    page.locator(`.kitchen-mode[data-view="${name}"]`).waitFor();
  const notes = () => page.evaluate(() => globalThis.journeyNotes);
  const shot = async (name) => {
    await page.evaluate(() => {
      document.documentElement.dataset.pantryTheme = "paper";
      document.documentElement.dataset.portalTheme = "light";
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png` });
  };

  await page.goto(URL);
  await page.getByRole("link", { name: "Kitchen mode" }).click();
  await view("quiet");
  check(
    await headlineIs("Nothing needs you now."),
    "with no decision, the screen says that nothing needs the person",
  );
  check(
    (await wall.locator(".pantry-glance-tile").count()) === 5 &&
      (await wall.locator(".pantry-glance-tile a").count()) === 0,
    "the quiet screen shows the five tiles of Today, and no tile is a link",
  );
  check(
    (await wall.innerText()).includes("Signed in: Mei"),
    "the bar names the signed-in member",
  );
  await shot("1-quiet");

  const readsBefore = reads;
  const notesBefore = await notes();
  waiting = [soldOut, discount];
  signal();
  await view("decision");
  check(
    await button("Change it").isDisabled(),
    "a new decision takes no tap at first",
  );
  check(
    (await headlineIs("Create a discount")) &&
      (await status()) === "2 decisions wait",
    "a staged decision takes the screen with no touch: the one that ends first",
  );
  check(reads > readsBefore, "the signal makes the screen read its decisions");
  check((await notes()) > notesBefore, "a new decision sounds");
  check(
    (await wall.locator(".kitchen-mode-photo").count()) === 0,
    "a decision that names no product shows no photo",
  );
  await shot("2-decision");

  await button("Change it").click();
  await view("outcome");
  check(
    sent.join("|") === "allow 2 digest_2",
    `Change it sends the allow of this card (${sent.join("|")})`,
  );
  check(
    (await headlineIs("The discount works now.")) &&
      (await wall.innerText()).includes("Mei approved it at"),
    "the outcome says the sentence of the change and who approved it",
  );
  check(
    await button("Undo").isDisabled(),
    "Undo takes no tap at first, so a double tap does not undo the change",
  );
  await shot("3-outcome");
  undoFails = true;
  await button("Undo").click();
  await wall.getByText("This cannot be undone here now.").waitFor();
  check(
    (await headlineIs("The discount works now.")) &&
      (await button("Undo").isEnabled()),
    "an undo that Pantry refuses shows the reason, and the outcome stays",
  );
  await button("Undo").click();
  await wall.getByText("Undone", { exact: true }).waitFor();
  check(
    sent.slice(1).join("|") === "undo 2|undo 2" &&
      (await headlineIs("The discount is off.")) &&
      (await wall.innerText()).includes("Mei took it back at"),
    `Undo sends the undo of this card and says what stands now (${sent.join("|")})`,
  );
  check(
    (await button("Undo").count()) === 0,
    "an undone change has no second Undo",
  );
  await shot("9-undone");
  sent.length = 1;

  await button("Next decision").click();
  await view("decision");
  check(
    await headlineIs("Mark an item as sold out"),
    "the next decision follows after a tap",
  );
  await button("Later").click();
  await view("quiet");
  check(
    (await headlineIs("1 decision waits for later.")) && sent.length === 1,
    "Later puts the decision aside and sends no answer",
  );
  await shot("4-later");
  await button("Show it").click();
  await view("decision");
  await button("Don\u2019t change it").click();
  await view("quiet");
  check(
    sent[1] === "refuse 1 digest_1" &&
      (await headlineIs("Nothing needs you now.")),
    `Don't change it sends the refusal, and the screen is quiet (${sent[1]})`,
  );

  waiting = [stop];
  signal();
  await view("decision");
  check(
    (await wall.innerText()).includes("Answer this on your own device.") &&
      (await wall.getByRole("button").allInnerTexts()).join("|") ===
        "Exit|Later",
    "a level 3 decision shows no button but Later",
  );
  await shot("5-level-3");
  waiting = [board];
  signal();
  await wall.getByText("Publish a menu board").waitFor();
  const text = await wall.innerText();
  check(
    text.includes("It is on your own screen.") &&
      !text.includes("Winter counter"),
    "a fact that a person wrote shows its label and not its value",
  );

  valueChanged = true;
  await button("Change it").click();
  await wall.getByText("A value changed. Look at the card again.").waitFor();
  check(
    sent.at(-1) === "allow 3 digest_3" &&
      (await page.locator(`.kitchen-mode[data-view="decision"]`).count()) === 1,
    "an allow that Pantry refuses shows the reason, and the decision stays",
  );
  await button("Change it").click();
  await view("outcome");
  check(
    sent.at(-1) === "allow 3 digest_3_new",
    `the next answer names the new values (${sent.at(-1)})`,
  );
  check(
    (await button("Undo").count()) === 0,
    "a change with no undo shows no Undo button",
  );
  waiting = [financier];
  signal();
  await wall.locator(".kitchen-mode-answers button").click();
  await view("decision");
  await wall.getByText(/^Wed|^Thu|^Fri|^Sat|^Sun|^Mon|^Tue/u).waitFor();
  const photo = wall.locator(".kitchen-mode-photo");
  const bakeText = (await wall.innerText()).replaceAll(/\s+/gu, " ");
  check(
    (await photo.getAttribute("alt")) === "Brown butter financier" &&
      (await photo.evaluate((each) => each.decode().then(() => each.width))) >
        300,
    "a decision about a product shows the photo of the product",
  );
  check(
    bakeText.includes("Product Brown butter financier") &&
      !bakeText.includes("It is on your own screen."),
    "a product name of the catalogue shows on the wall",
  );
  check(
    /On the counter 50 of 48 Last sold out \w{3} 11:40/u.test(bakeText),
    `the screen adds the live counter and the last sell-out (${bakeText})`,
  );
  await shot("7-bake-decision");

  await page.setViewportSize({ width: 320, height: 690 });
  const fit = await wall.evaluate((node) => ({
    wide: node.scrollWidth > node.clientWidth,
    tall: node.scrollHeight > node.clientHeight,
    columns: new Set(
      [...node.querySelectorAll(".kitchen-mode-answers button")].map(
        (each) => each.getBoundingClientRect().left,
      ),
    ).size,
  }));
  check(
    !fit.wide && !fit.tall && fit.columns === 1,
    "at 320 px the photo, the facts and one column of answers fit",
  );
  await shot("6-phone");
  await page.setViewportSize({ width: 1194, height: 834 });
  waiting = [noPicture, financier];
  await button("Change it").click();
  await view("outcome");
  check(
    sent.at(-1) === "allow 5 digest_5" && (await photo.count()) === 1,
    `the live facts are not a part of the answer, and the outcome keeps the photo (${sent.at(-1)})`,
  );
  await shot("8-bake-outcome");
  await button("Undo").click();
  await wall.getByText("Undone", { exact: true }).waitFor();
  check(
    sent.at(-1) === "undo 5" &&
      (await headlineIs("The counter level is 48 pieces now.")) &&
      (await photo.count()) === 1,
    `Undo puts a counter level back, and the photo stays (${sent.at(-1)})`,
  );
  await shot("10-bake-undone");
  await button("Next decision").click();
  await view("decision");
  await wall.getByText("Matcha financier").waitFor();
  await page.waitForTimeout(500);
  check(
    (await photo.count()) === 0,
    "a photo that does not load leaves no broken picture",
  );

  const beforePad = sent.length;
  const keys = () => wall.locator(".kitchen-mode-answers kbd").allInnerTexts();
  check((await keys()).length === 0, "with no pad, the buttons name no key");
  waiting = [discount, soldOut];
  signal();
  await headlineIs("Create a discount");
  await page.waitForTimeout(900);
  await page.keyboard.press("PageUp");
  await wall.getByText("Left key").waitFor();
  check(
    sent.length === beforePad &&
      (await keys()).join("|") === "Left key|Right key",
    "the first key of a pad answers nothing, and the buttons then name the keys",
  );
  await shot("17-pad");
  await page.setViewportSize({ width: 320, height: 690 });
  check(
    await wall.evaluate((node) => node.scrollHeight <= node.clientHeight),
    "at 320 px the names of the keys fit",
  );
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("PageUp");
  await view("outcome");
  check(
    sent.slice(beforePad).join("|") === "allow 2 digest_2",
    `the left key allows the decision one time (${sent.slice(beforePad).join("|")})`,
  );
  await page.keyboard.press("PageDown");
  await page.keyboard.press("ArrowLeft");
  check(
    (await page.locator('.kitchen-mode[data-view="outcome"]').count()) === 1 &&
      sent.length === beforePad + 1,
    "no key undoes a change or leaves the outcome",
  );
  await button("Next decision").click();
  await view("decision");
  await page.keyboard.press("ArrowRight");
  check(
    sent.length === beforePad + 1,
    "a key takes no answer for a decision that just arrived",
  );
  await page.waitForTimeout(900);
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await view("quiet");
  check(
    sent.slice(beforePad + 1).join("|") === "refuse 1 digest_1",
    `the right key refuses the decision, and a key that stays down answers one time (${sent.slice(beforePad + 1).join("|")})`,
  );
  waiting = [stop];
  signal();
  await view("decision");
  await page.waitForTimeout(900);
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  check(
    sent.length === beforePad + 2 && (await keys()).length === 0,
    "a key answers no level 3 decision",
  );

  await button("Exit").click();
  await page.locator(".operation-card").waitFor();
  check(
    (await page.locator(".kitchen-mode").count()) === 0,
    "Exit closes kitchen mode, and Today shows the decision as a card",
  );

  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved, sent };
};
