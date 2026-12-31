async function demoJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/playwright/demo";
  const home = "/portal/demo-patisserie/shop";
  const context = await page.context().browser().newContext();
  const tab = await context.newPage();
  await tab.addInitScript(() => {
    globalThis.demoMicrophones = 0;
    if (navigator.mediaDevices === undefined) return;
    navigator.mediaDevices.getUserMedia = async () => {
      globalThis.demoMicrophones += 1;
      throw new DOMException(
        "The demo opens no microphone.",
        "NotAllowedError",
      );
    };
  });
  const sent = [];
  tab.on("request", (request) => {
    const path = request.url().replace(/^https?:\/\/[^/]+/u, "");
    if (path.startsWith("/v1/")) sent.push(path);
  });
  const problems = [];
  const expect = (condition, message) => {
    if (!condition) problems.push(message);
  };
  const misses = () => tab.evaluate(() => [...(globalThis.demoMisses ?? [])]);
  const shows = (text) =>
    tab
      .getByText(text)
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
  const open = async (name) => {
    await tab
      .getByRole("navigation")
      .getByRole("link", { name, exact: true })
      .first()
      .click();
    await tab.waitForTimeout(1_200);
  };
  await tab.setViewportSize({ width: 1440, height: 1100 });
  await tab.goto(`${origin}/demo`);
  await tab.getByRole("heading", { level: 1, name: "Today" }).waitFor();

  expect(
    await shows(/so far from \d+ orders/u),
    "Today shows no sales of the day.",
  );
  expect(await shows("Houjicha financier"), "Today shows no product.");
  expect(
    (await tab.locator(".today-counter li").count()) === 8,
    "The counter card does not show eight products.",
  );
  const bars = await tab
    .locator(".today-levels li")
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(
    bars.length === 5 && bars.some((text) => / g of /u.test(text)),
    "The stock card shows no ingredient with a unit.",
  );
  const ordersBefore = Number(
    (
      await tab
        .getByText(/so far from \d+ orders/u)
        .first()
        .textContent()
    )
      .match(/from (\d+) orders/u)
      .at(1),
  );

  await tab.getByRole("button", { name: "Start", exact: true }).first().click();
  await tab.waitForTimeout(1_500);
  expect(
    (await tab.getByText("Bake run: running.").count()) === 2,
    `The approved bake does not run on Today: ${await tab.locator(".work-list").first().innerText()}`,
  );

  await open("Register");
  await tab.getByRole("button", { name: /Maple financier/u }).click();
  await tab.getByRole("button", { name: /^Complete cash sale/u }).click();
  await tab.waitForTimeout(1_500);
  await open("Today");
  expect(
    await shows(`from ${ordersBefore + 1} orders`),
    "The sale of the Register is not on Today.",
  );

  await open("Products");
  const productStates = await tab.getByRole("table").first().innerText();
  for (const state of [
    "Out of stock",
    "Low stock",
    "Not counted",
    "Product link missing",
    "Made to order",
    "Stock tracking not configured",
  ])
    expect(productStates.includes(state), `Products shows no "${state}".`);
  const archived = tab.getByRole("button", { name: /^Archived/u });
  expect(
    /[1-9]/u.test(await archived.innerText()),
    "Products has no archived product.",
  );
  await tab
    .getByRole("button", { name: "Maple financier", exact: true })
    .click();
  expect(
    await shows("allocated to order"),
    "The sale of the Register holds no piece of its product.",
  );
  expect(
    (await shows(/^Lot /u)) && (await shows("Production")),
    "The product shows no lot and no bake.",
  );
  for (const [button, text, problem] of [
    [
      "Request production",
      "Ingredients for this request",
      "The production request shows no ingredient.",
    ],
    ["Count stock", "Amount you counted", "The stock count does not open."],
  ]) {
    await tab.getByRole("button", { name: button, exact: true }).click();
    expect(await shows(text), problem);
    expect(
      (await tab.locator("dialog[open]").count()) === 1,
      `${button} opens a second panel on top of the drawer.`,
    );
    await tab.getByRole("button", { name: "Cancel", exact: true }).click();
  }
  await tab.keyboard.press("Escape");

  await tab
    .getByRole("navigation")
    .getByRole("link", { name: "Ingredients", exact: true })
    .first()
    .click();
  await tab
    .getByRole("button", { name: "Pasteurised egg whites", exact: true })
    .click();
  expect(
    (await shows("Incoming purchases")) && (await shows(/received of/u)),
    "The ingredient shows no incoming purchase.",
  );
  expect(await shows("production"), "The ingredient shows no use by a bake.");
  await tab
    .getByRole("button", { name: "Receive supplies", exact: true })
    .click();
  expect(
    await shows(/ to come$/u),
    "The delivery does not name its open purchase.",
  );
  expect(
    Number(await tab.getByLabel(/^Quantity received/u).inputValue()) > 0,
    "The delivery does not fill the amount of its purchase.",
  );
  await tab.getByRole("button", { name: "Cancel", exact: true }).click();
  await tab.keyboard.press("Escape");
  await tab.getByRole("button", { name: "Timeline", exact: true }).click();
  expect(
    await shows(/Late deliveries/u),
    "The stock timeline shows no delivery.",
  );

  await tab.getByRole("link", { name: "Purchasing", exact: true }).click();
  for (const typed of ["", "Test Mill"]) {
    await tab
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    const name = tab.getByLabel("Supplier name", { exact: true });
    expect(
      (await name.inputValue()) === typed,
      "The drawer of a new supplier loses what a person typed.",
    );
    await name.fill("Test Mill");
    await tab.keyboard.press("Escape");
    await tab.locator("dialog[open]").waitFor({ state: "hidden" });
  }
  await tab.getByRole("button", { name: /^Supplier payments/u }).click();
  expect(
    (await shows("Needs approval")) && (await shows("Returned")),
    "Purchasing shows no supplier payout.",
  );
  expect(
    await shows("The bank reports something different"),
    "Purchasing shows no payout record that contradicts the bank.",
  );

  await open("Today");
  await tab.getByRole("link", { name: "Ask", exact: true }).click();
  const chat = tab.getByRole("complementary", { name: "Chat", exact: true });
  const thread = chat.getByRole("region", { name: "AI conversation" });
  const box = thread.getByPlaceholder("Ask anything…");
  const appears = (locator) =>
    locator
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
  const chatOpens = await appears(box);
  const chatAlerts = (await chat.getByRole("alert").allInnerTexts()).filter(
    (text) => text.trim().length > 0,
  );
  expect(
    chatOpens && chatAlerts.length === 0,
    `The chat does not open. ${chatAlerts.join(" | ") || "It has no message field."}`,
  );
  if (chatOpens) {
    await box.fill("How are the sales today?");
    await box.press("Enter");
    const sale = thread
      .getByRole("log")
      .getByRole("article", { name: "Assistant" })
      .filter({ hasText: `${ordersBefore + 1} orders` });
    expect(await appears(sale), "The chat does not know the sale.");
    const asked = new URL(tab.url()).searchParams.get("conversation");
    const threads = chat.getByRole("navigation", { name: "Chat threads" });
    const reopen = async (link) => {
      await chat.getByRole("button", { name: "Open history" }).click();
      const shown = await appears(link);
      if (shown) await link.first().click();
      await tab.waitForTimeout(1_200);
      return shown;
    };
    expect(
      (await reopen(
        threads.getByRole("link", { name: "What should we bake next?" }),
      )) && (await sale.count()) === 0,
      "Another chat of the history does not open.",
    );
    await chat.getByRole("button", { name: "Open history" }).click();
    expect(
      (await appears(threads.getByRole("link"))) &&
        (await threads.getByText(/^Deleted on /u).count()) === 0,
      "The history of the example shop is empty or shows a delete date.",
    );
    await chat.getByRole("button", { name: "Close chat history" }).click();
    expect(
      asked !== null &&
        (await reopen(threads.locator(`a[href*="conversation=${asked}"]`))) &&
        (await appears(sale)),
      "The asked chat does not open again from the history.",
    );
    await tab.screenshot({ path: `${artifacts}/chat.png` });
  }
  expect(
    (await misses()).length === 0,
    `No answer for ${(await misses()).join(", ")}`,
  );

  const filled = {
    "products/product_patisserie_financier_maple": "Change confirmed",
    devices: "Fault",
    "agents?view=activity": "Waits for a person",
    "agents?view=activity&case=case_refund_2038": "Governed effect",
    "agents?view=schedules": /\d runs/u,
    knowledge: "Waiting for review",
    "knowledge?view=evals&eval=eval_delivery_change":
      "Proposed memory: passed all 2 scenarios.",
    checkout: "Live on 1 storefront",
    vault: "Hinata Dairy orders",
    access: "Connected systems",
  };
  const pages = [];
  for (const name of [
    "",
    "orders",
    "order-queue",
    "shop-hours",
    "payments",
    "payouts",
    "register",
    "bakes",
    "menus",
    "products",
    "products/product_patisserie_financier_maple",
    "recipes",
    "costs",
    "discounts",
    "inventory",
    "suppliers",
    "production-requests",
    "workflow-simulator",
    "devices",
    "inbox",
    "agents",
    "agents?view=activity",
    "agents?view=activity&case=case_refund_2038",
    "agents?view=schedules",
    "knowledge",
    "knowledge?view=evals&eval=eval_delivery_change",
    "integrations",
    "checkout",
    "terminals",
    "vault",
    "jev",
    "billing",
    "access",
    "settings",
  ]) {
    await tab.goto(`${origin}${home}${name === "" ? "" : `/${name}`}`);
    await tab.waitForTimeout(name === "workflow-simulator" ? 6_000 : 2_500);
    await tab.screenshot({
      path: `${artifacts}/${(name || "today").replaceAll(/[/?&=]/gu, "-")}.png`,
    });
    const found = await tab.evaluate(() => ({
      alerts: [...document.querySelectorAll('[role="alert"]')]
        .map((element) => element.textContent.trim())
        .filter((text) => text.length > 0),
    }));
    if (name in filled)
      expect(
        await shows(filled[name]),
        `${name}: the page does not show "${filled[name]}".`,
      );
    if (name === "devices") {
      await tab.getByRole("button", { name: "Touchscreen designer" }).click();
      await tab.getByRole("button", { name: "Preview", exact: true }).click();
      await tab.locator(".guition-preview canvas").waitFor();
      await tab.screenshot({ path: artifacts + "/touchscreen.png" });
    }
    if (name === "discounts") {
      await tab
        .getByRole("button", { name: "Add discount", exact: true })
        .first()
        .click();
      const reminder = tab
        .getByRole("note")
        .filter({ hasText: "Customers cannot enter this code yet." });
      const reminded = await reminder.waitFor({ timeout: 10_000 }).then(
        () => true,
        () => false,
      );
      expect(
        reminded &&
          (await reminder.innerText()).includes(
            "The checkout page of Demo Pâtisserie has no field for a code.",
          ),
        "discounts: the form does not say that the checkout has no code field.",
      );
      await tab.screenshot({ path: `${artifacts}/discounts-code-field.png` });
      await tab.getByRole("radio", { name: "By itself", exact: true }).check();
      expect(
        (await reminder.count()) === 0,
        "discounts: an automatic offer still asks for the code field.",
      );
      await tab
        .getByRole("radio", { name: "With a code", exact: true })
        .check();
      await reminder
        .getByRole("link", {
          name: "Turn on the field in Menu Designer › Checkout",
        })
        .click();
      const builder = await tab
        .getByRole("switch", { name: "Field for a discount code" })
        .or(tab.getByRole("checkbox", { name: "Field for a discount code" }))
        .waitFor({ timeout: 15_000 })
        .then(
          () => true,
          () => false,
        );
      expect(
        builder && new URL(tab.url()).search === "?tab=checkout",
        "discounts: the link does not open the Checkout tab with the code field.",
      );
    }
    if (name === "recipes") {
      await tab.getByText("With method", { exact: true }).click();
      const row = (title) =>
        tab.locator(".recipe-list-item", { hasText: title }).first();
      const sheet = tab.locator("li[data-open=true]");
      expect(
        (await row("Brown butter financier").innerText()).includes(
          "8 flavours",
        ),
        "recipes: the financiers are not one recipe with eight flavours.",
      );
      await row("Brown butter financier").click();
      expect(
        (await sheet
          .getByLabel("Quantity of Roasted hazelnut flour & nibs in Hazelnut")
          .inputValue()) === "40" &&
          (await sheet.locator(".recipe-step-flavour").count()) > 0,
        "recipes: the flavour grid or the steps of a flavour are missing.",
      );
      await sheet.getByRole("button", { name: "Open the recipe card" }).click();
      await tab.getByRole("button", { name: /pieces more$/u }).click();
      expect(
        /Cultured unsalted butter\s+250 g/u.test(
          await tab.locator(".recipe-card-ingredients").innerText(),
        ),
        "recipes: the card does not show two batches.",
      );
      await tab.screenshot({ path: `${artifacts}/recipes-card.png` });
      await tab.getByRole("button", { name: "Back to Recipes" }).click();
      await row("Steak and pepper pie").click();
      expect(
        (await sheet
          .getByRole("button", { name: "Open the recipe Shortcrust" })
          .count()) > 0 &&
          (await sheet.locator(".recipe-timeline-sum").innerText()).includes(
            "Start Shortcrust first",
          ),
        "recipes: the pie shows no part or no timeline.",
      );
      await tab.screenshot({ path: `${artifacts}/recipes-timeline.png` });
    }
    if (name === "bakes") {
      await tab.getByRole("button", { name: "Tomorrow", exact: true }).click();
      await tab.waitForTimeout(1_000);
      expect(
        (await shows(/Decide by \d{2}:\d{2}/u)) &&
          (await shows("Pear pastry")) &&
          (await tab.getByRole("button", { name: "Accept" }).count()) > 0,
        "Bakes › Tomorrow shows no deadline, product or Accept.",
      );
      await tab.screenshot({ path: `${artifacts}/bakes-plan.png` });
    }
    if (name === "menus") {
      const home = tab.getByRole("region", {
        name: "Your designs",
        exact: true,
      });
      await home
        .getByRole("button", { name: /^Open /u })
        .first()
        .click();
      await home.waitFor({ state: "detached", timeout: 15_000 });
      await tab
        .waitForFunction(
          () => {
            const items = [
              ...document.querySelectorAll(
                ".menu-board-item:not([data-filler])",
              ),
            ];
            return (
              items.length > 0 &&
              items.every(
                (item) => (item.querySelector("img")?.naturalWidth ?? 0) > 0,
              )
            );
          },
          undefined,
          { timeout: 15_000 },
        )
        .catch(() => undefined);
      const board = await tab
        .locator(".menu-board-item:not([data-filler])")
        .evaluateAll((items) =>
          items.map((item) => ({
            photo: (item.querySelector("img")?.naturalWidth ?? 0) > 0,
            price: /[¥￥]\s?[\d,]+/u.test(item.textContent),
          })),
        );
      expect(
        board.length > 0 && board.every((item) => item.photo && item.price),
        "menus: the board shows a product with no photo or no price.",
      );
      const loads = (selector) =>
        tab
          .waitForFunction(
            (images) => {
              const found = [...document.querySelectorAll(images)];
              return (
                found.length > 0 &&
                found.every((image) => image.naturalWidth > 0)
              );
            },
            selector,
            { timeout: 10_000 },
          )
          .then(
            () => true,
            () => false,
          );
      await tab.getByRole("tab", { name: "Images", exact: true }).click();
      if (await loads(".menu-board-image-tile img")) {
        await tab
          .locator(".menu-board-image-tile")
          .first()
          .getByRole("button", { name: /^Add /u })
          .click();
        expect(
          await loads(".menu-board-image"),
          "menus: an image of the library does not show on the board.",
        );
      } else
        problems.push(
          "menus: the Images tab shows no image, or an image that does not load.",
        );
    }
    const missed = await misses();
    expect(missed.length === 0, `${name}: no answer for ${missed.join(", ")}`);
    expect(found.alerts.length === 0, `${name}: ${found.alerts.join(" | ")}`);
    pages.push(name || "today");
  }
  await tab.goto(`${origin}${home}/bakes`);
  await tab.waitForTimeout(2_500);
  await tab
    .locator(".bake-row", { hasText: "Steak and pepper pie" })
    .getByRole("link", { name: /^Recipe card/u })
    .click();
  const card = tab.getByRole("article", {
    name: "Recipe card of Steak and pepper pie",
  });
  await card.waitFor({ timeout: 15_000 });
  const pieces = card.getByRole("textbox", { name: "Pieces to make" });
  expect(
    new URL(tab.url()).searchParams.get("pieces") === "12" &&
      (await pieces.inputValue()) === "12",
    `bench: the card of the bake is not for 12 pies (${tab.url()}).`,
  );
  expect(
    /Domestic chuck & shin beef\s+1,850 g/u.test(
      await card.locator(".recipe-card-ingredients").innerText(),
    ),
    `bench: 12 pies do not take 1,850 g of beef: ${await card.locator(".recipe-card-ingredients").innerText()}`,
  );
  const amounts = await card
    .locator(".recipe-card-ingredients strong, .recipe-step-item strong")
    .allInnerTexts();
  expect(
    amounts.length > 10 && amounts.every((amount) => !/\.\d{2}/u.test(amount)),
    `bench: an amount has more than one decimal: ${amounts.join(" | ")}`,
  );
  await card
    .getByRole("button", { name: "Start a 35 min timer for step 8" })
    .click();
  expect(
    /^3[45]:\d{2}$/u.test(await card.getByRole("timer").innerText()),
    "bench: the bake step shows no time that is left.",
  );
  await tab.screenshot({ path: `${artifacts}/bench-card.png` });
  await open("Today");
  const timers = tab.getByRole("region", { name: "Timers" });
  const running = timers.locator('.bench-timer[data-state="running"]');
  expect(
    (await running.count()) === 1 &&
      (await running.innerText()).includes("Steak and pepper pie · Step 8") &&
      /^3[34]:\d{2}$/u.test(await running.getByRole("timer").innerText()),
    `bench: Today does not show the running timer of the pie: ${await timers.innerText()}`,
  );
  await tab.screenshot({ path: `${artifacts}/bench-timer-today.png` });
  await timers
    .getByRole("link", { name: "Steak and pepper pie · Step 8" })
    .click();
  await card.waitFor({ timeout: 15_000 });
  expect(
    (await pieces.inputValue()) === "12" &&
      (await card.getByRole("timer").count()) === 1,
    "bench: the timer does not lead back to the card of 12 pies.",
  );
  await card
    .getByRole("button", { name: "Cancel the timer of step 8" })
    .click();
  expect(
    (await timers.locator(".bench-timer").count()) === 0,
    "bench: a cancelled timer stays in the strip.",
  );
  const benchMisses = await misses();
  expect(
    benchMisses.length === 0,
    `bench: no answer for ${benchMisses.join(", ")}`,
  );

  await tab.goto(`${origin}${home}/workflow-simulator`);
  await tab
    .getByRole("button", { name: "Recipes", exact: true })
    .click({ timeout: 120_000 });
  await tab
    .getByRole("button", { name: "← Back", exact: true })
    .first()
    .click();
  await tab.getByRole("button", { name: /^Caffe latte/u }).click();
  await tab
    .getByRole("button", { name: "Prepare caffe latte", exact: true })
    .click();
  await tab
    .getByRole("button", { name: "Back to recipes", exact: true })
    .waitFor({ timeout: 240_000 });
  await tab.getByRole("button", { name: "Workflow", exact: true }).click();
  const graph = await tab
    .locator('.recipe-graph[data-graph="ready"] [data-graph-node]')
    .first()
    .waitFor({ timeout: 60_000 })
    .then(
      () => true,
      () => false,
    );
  expect(graph, "simulator: the recipe Workflow shows no graph.");
  await tab.screenshot({ path: `${artifacts}/simulator-recipe-workflow.png` });
  const unanswered = await misses();
  expect(
    unanswered.length === 0,
    `simulator recipe: no answer for ${unanswered.join(", ")}`,
  );
  await tab.goto(`${origin}${home}/workflow-simulator`);
  const back = tab.getByRole("button", { name: "Back to home" }).first();
  await back.waitFor();
  await back.click();
  await tab.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  expect(
    await tab
      .getByRole("navigation")
      .getByRole("link", { name: "Orders", exact: true })
      .first()
      .isVisible(),
    "After the Simulator the sidebar stays hidden.",
  );
  expect(sent.length === 0, `Requests left the tab: ${sent.join(", ")}`);

  await tab.goto(`${origin}${home}`);
  await tab.getByRole("heading", { level: 1, name: "Today" }).waitFor();

  const voiceButton = tab.getByRole("button", {
    name: /^Voice control stopped/u,
  });
  const voiceShows = await voiceButton.waitFor({ timeout: 10_000 }).then(
    () => true,
    () => false,
  );
  expect(voiceShows, "Today shows no voice button.");
  if (voiceShows) {
    await voiceButton.click();
    const voiceDialog = tab.getByRole("dialog", { name: "Voice control" });
    expect(
      await voiceDialog
        .getByText("Voice control is off for this workspace")
        .first()
        .waitFor({ timeout: 5_000 })
        .then(
          () => true,
          () => false,
        ),
      "The voice dialog does not say that voice control is off.",
    );
    await tab.screenshot({ path: `${artifacts}/voice-control-off.png` });
    await voiceDialog
      .getByRole("button", { name: "Try again", exact: true })
      .click();
    await tab.waitForTimeout(1_000);
  }
  expect(
    (await tab.evaluate(() => globalThis.demoMicrophones)) === 0,
    "The demo opened a microphone.",
  );
  const voiceMisses = await misses();
  expect(
    voiceMisses.length === 0,
    `voice: no answer for ${voiceMisses.join(", ")}`,
  );

  await tab.goto(`${origin}${home}/books`);
  await tab.waitForTimeout(2_500);
  await tab.evaluate(() => {
    const demoFetch = window.fetch;
    globalThis.booksSent = [];
    window.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (
        (init?.method ?? "GET").toUpperCase() === "POST" &&
        url.includes("/books/")
      )
        globalThis.booksSent.push({
          path: new URL(url, window.location.origin).pathname,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
      return demoFetch(input, init);
    };
  });
  const waitingBars = tab.locator(".books-waiting-bar");
  const tNumberFields = waitingBars.getByRole("textbox", {
    name: "T-number",
    exact: true,
  });
  expect(
    (await waitingBars.count()) === 3 && (await tNumberFields.count()) === 2,
    "Books: the two rows that are not a supplier's bill do not each show a T-number field.",
  );
  const dairyBar = waitingBars.filter({
    hasText: "A bill by email. Check the account and the tax, then confirm.",
  });
  const dairyField = dairyBar.getByRole("textbox", {
    name: "T-number",
    exact: true,
  });
  const dairyConfirm = dairyBar.getByRole("button", {
    name: "Confirm",
    exact: true,
  });
  await dairyField.fill("T12");
  expect(
    (await dairyBar.getByText("A T-number is T and 13 digits.").count()) ===
      1 && (await dairyConfirm.isDisabled()),
    "Books: a T-number that is not T and 13 digits does not keep the confirm off.",
  );
  await dairyField.fill("T９２３４５６７８９０１２３");
  expect(
    await dairyConfirm.isEnabled(),
    "Books: a T-number of T and 13 digits keeps the confirm off.",
  );
  await dairyConfirm.click();
  await tab.waitForTimeout(1_000);
  await tab.screenshot({ path: `${artifacts}/books-t-number.png` });
  const booksSent = await tab.evaluate(() => globalThis.booksSent);
  const confirmSent = booksSent.find((each) => each.path.endsWith("/confirm"));
  expect(
    confirmSent?.body?.registrationNumber === "T9234567890123",
    `Books: the confirm did not send the typed T-number (${JSON.stringify(booksSent)}).`,
  );

  await tab
    .getByRole("button", { name: /^Switch workspace: Demo Pâtisserie/u })
    .click();
  await tab.getByRole("link", { name: /^All organisations/u }).click();
  await tab.waitForURL(`${origin}/portal`);
  await tab.waitForTimeout(1_500);
  expect(
    sent.some((path) => path.startsWith("/v1/control/session")),
    "After the demo the Organisations page asks no server.",
  );
  await context.close();

  const linkContext = await page.context().browser().newContext();
  const linkTab = await linkContext.newPage();
  await linkTab.goto(`${origin}${home}/payments`);
  const linkOpens = await linkTab
    .getByText("Waiting for the buyer")
    .first()
    .waitFor({ timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
  expect(linkOpens, "A shared link to a demo page does not open the demo.");
  await linkContext.close();
  return {
    status: problems.length === 0 ? "passed" : "failed",
    problems,
    pages,
    booksTNumberConfirm: confirmSent ?? null,
    artifacts,
  };
}
