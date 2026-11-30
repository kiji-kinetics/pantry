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
  const todo = page.getByRole("region", { name: "To do", exact: true });
  const todoRow = (text) =>
    todo.getByRole("listitem").filter({ hasText: text });
  const card = (name) => page.getByRole("region", { name, exact: true });
  const brownButter = todoRow("Brown butter financier");
  await brownButter.getByText("48", { exact: true }).waitFor();
  // The counter card shows the same product from the same read.
  const counter = card("On the counter");
  const counterItem = (name) =>
    counter.getByRole("listitem").filter({ hasText: name });
  await counterItem("Brown butter financier")
    .getByText("Bake 48", { exact: true })
    .waitFor();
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
  await counterItem("Brown butter financier")
    .getByText("Baking", { exact: true })
    .waitFor();
  const oolong = todoRow("Oolong financier");
  if (
    (await oolong
      .getByRole("button", { name: "Start", exact: true })
      .count()) !== 1
  ) {
    throw new Error("A started bake changed the row of another product.");
  }
  // Two items to order are one row with their names, and it opens Purchasing.
  const toOrder = todoRow("2 items to order");
  await toOrder.getByText(/Almond flour \(kg\)/).waitFor();
  const purchasing = await toOrder
    .getByRole("link", { name: "Open", exact: true })
    .getAttribute("href");
  if (purchasing === null || !purchasing.endsWith("/suppliers"))
    throw new Error("The row of the items to order does not open Purchasing.");
  const failedPayments = await todoRow("2 payments failed")
    .getByRole("link", { name: "Open", exact: true })
    .getAttribute("href");
  if (failedPayments === null || !failedPayments.endsWith("/payments")) {
    throw new Error("The failed payments row does not open Payments.");
  }
  // Each row says its kind, and the page counts the rows.
  await todoRow("Refund for order #1042")
    .getByText("Approve", { exact: true })
    .waitFor();
  const rows = await todo.getByRole("listitem").count();
  await page.getByText(`${rows} things need you.`).waitFor();
  // The read answers newest first; the row names the order that waits longest.
  const pack = todoRow("2 orders to pack");
  await pack.getByText(/The oldest is Order #1048/).waitFor();
  const orders = await pack
    .getByRole("link", { name: "Open", exact: true })
    .getAttribute("href");
  if (orders === null || !orders.endsWith("/orders"))
    throw new Error("The row of two open orders does not open Orders.");
  // A low product with no proposal is work to look at, not "nothing to bake";
  // a product at its level is no work, so it has no row.
  await todoRow("Sesame financier")
    .getByText(/No bake is proposed/)
    .waitFor();
  await counterItem("Sesame financier")
    .getByText("No bake yet", { exact: true })
    .waitFor();
  if (await todoRow("Pineapple financier").count())
    throw new Error("A product at its level reads as work.");
  await counterItem("Pineapple financier")
    .getByText("Full", { exact: true })
    .waitFor();
  // The cards say their facts in words, so no fact is only in a chart.
  await card("Sales today")
    .getByText(/so far from \d+ orders?/)
    .waitFor();
  await card("Sales today")
    .getByRole("img", { name: /^Sales today against last / })
    .waitFor();
  await card("Stock to watch")
    .getByText("Of 5 items, 1 is out and 1 is low.", { exact: false })
    .waitFor();
  const almond = card("Stock to watch")
    .getByRole("listitem")
    .filter({ hasText: "Almond flour" });
  await almond.getByText("0 of 5", { exact: true }).waitFor();
  await card("Money")
    .getByText(/The margin is \d+% of the planned sales/)
    .waitFor();
  await card("Money")
    .getByText(/¥251,300 arrives in the bank in the next 7 days/)
    .waitFor();
  await card("What sold today")
    .getByText(/\d+ pieces in \d+ orders?\. .+ sold the most: \d+\./)
    .waitFor();
  await card("Busy hours")
    .getByText(/The busiest hour is .+: [\d.]+ orders? on average/)
    .waitFor();
  await card("Busy hours")
    .getByRole("img", {
      name: "Orders for each hour of each weekday",
      exact: true,
    })
    .waitFor();
  await page.screenshot({
    path: `${evidence}/today-after.png`,
    fullPage: true,
  });
  // The main pane clips what is wider than the screen, so the page measures
  // its own content too.
  await page.setViewportSize({ width: 320, height: 800 });
  if (
    !(await page.evaluate(
      "document.documentElement.scrollWidth <= innerWidth && document.querySelector('.today').getBoundingClientRect().right <= innerWidth",
    ))
  ) {
    throw new Error("Today exceeds the narrow viewport.");
  }
  // In shadow mode an approval sends nothing, so no text may say that it bakes.
  await page.goto(`${origin}/home-preview.html?scenario=shadow`);
  const shadowRow = page
    .getByRole("region", { name: "To do", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Brown butter financier" });
  await shadowRow.getByRole("button", { name: "Approve", exact: true }).click();
  await shadowRow.getByText("Shadow run: running.", { exact: true }).waitFor();
  if (await page.getByRole("button", { name: "Start", exact: true }).count())
    throw new Error("Shadow mode offers to start a bake.");
  await page
    .getByRole("region", { name: "To do", exact: true })
    .getByText(/Order #1042, /)
    .waitFor();
  await page.goto(`${origin}/home-preview.html`);
  await page.getByText("Nothing needs you now.", { exact: true }).waitFor();
  await page
    .getByText("Each product is at its level.", { exact: false })
    .waitFor();
  await page
    .getByText("Each of the 5 counted items has enough stock.", {
      exact: true,
    })
    .waitFor();
  if (await page.getByRole("button", { name: "Start", exact: true }).count()) {
    throw new Error("A day with enough stock offers a bake to start.");
  }
  if (await page.getByText(/things? needs? you\./).count())
    throw new Error("A quiet day counts work.");
  checks.push(
    "Today starts one bake by keyboard from the To do list, and the counter card follows; each row says its kind and opens its page; the cards say their facts in words; a quiet day shows no work, and the page fits 320 pixels.",
  );

  // A shop with no robots: Today shows how many to bake and opens Bakes.
  await page.goto(`${origin}/home-preview.html?scenario=hand`);
  const handRow = page
    .getByRole("region", { name: "To do", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Brown butter financier" });
  await handRow.getByText("48", { exact: true }).waitFor();
  await handRow.getByRole("link", { name: "Bake", exact: true }).waitFor();
  if (await handRow.getByRole("button").count())
    throw new Error("Today records a bake by itself.");

  // The Bake tab: a person records a bake with one press, by keyboard.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(`${origin}/kitchen-preview.html?page=bakes&scenario=hand`);
  const productRow = (name) =>
    page
      .getByRole("list", { name: "Bakes of today", exact: true })
      .getByRole("listitem")
      .filter({ hasText: name });
  const detailOf = (name) =>
    productRow(name).locator(".bake-row-detail").innerText();
  const focusIn = (name) =>
    productRow(name).evaluate((row) => row.contains(document.activeElement));
  const press = async (name) => {
    await page.getByRole("button", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };
  const setMode = (mode) =>
    page.evaluate((value) => {
      window.bakePreview.mode = value;
    }, mode);
  const writesOf = () => page.evaluate(() => window.bakePreview.writes);
  const fits = async (state) => {
    if (
      !(await page.evaluate(
        "document.documentElement.scrollWidth <= innerWidth",
      ))
    )
      throw new Error(`The Bake tab is too wide: ${state}.`);
  };
  const butterName = "Brown butter financier";
  const oolongName = "Oolong financier";
  await productRow(butterName).getByText("48", { exact: true }).waitFor();
  if (
    await page.getByRole("button", { name: "Robot bakes", exact: true }).count()
  )
    throw new Error("A shop with no robot kitchen shows Robot bakes.");
  const sizes = await productRow(butterName).evaluate((row) => {
    const size = (selector) => getComputedStyle(row.querySelector(selector));
    return {
      name: size(".bake-row-name").fontSize,
      number: size(".bake-number").fontSize,
      detail: size(".bake-row-detail").fontSize,
      button: row.querySelector("button").getBoundingClientRect().height,
      weights: ["strong", ".bake-row-name", "button"].map((selector) =>
        Number(size(selector).fontWeight),
      ),
    };
  });
  if (
    sizes.name !== "32px" ||
    sizes.number !== "44px" ||
    sizes.detail !== "22px" ||
    sizes.button !== 96 ||
    sizes.weights.some((weight) => weight > 500)
  )
    throw new Error(`The Bake row has wrong sizes: ${JSON.stringify(sizes)}.`);

  // Nothing says that the bake is saved before the Platform says so.
  await setMode("hold");
  await press(`Baked 48 ${butterName}`);
  await page.waitForFunction(() => window.bakePreview.writes.length === 1);
  if ((await detailOf(butterName)) !== "Saving…")
    throw new Error(
      "A bake with no answer does not read as a write that runs.",
    );
  if (await page.getByRole("button", { name: `Undo ${butterName}` }).count())
    throw new Error("A bake with no answer reads as baked.");
  if (!(await focusIn(butterName)))
    throw new Error("The focus left the row during the write.");
  await setMode("answer");
  await page.evaluate(() => window.bakePreview.release());
  await page.getByRole("button", { name: `Undo ${butterName}` }).waitFor();
  if ((await detailOf(butterName)) !== "Baked")
    throw new Error("A saved bake does not read as baked.");
  if (!(await focusIn(butterName)))
    throw new Error("The focus left the row after the write.");

  // Two presses on − make one correction, with the revision that was read.
  await press(`One less ${butterName}`);
  await page.keyboard.press("Enter");
  if ((await detailOf(butterName)) !== "Not saved yet, 2 to waste")
    throw new Error("A count that was not sent reads as saved.");
  if ((await writesOf()).length !== 1)
    throw new Error("A count went out before the person stopped.");
  await productRow(butterName).getByText("Baked, 2 to waste").waitFor();
  const afterCount = await writesOf();
  if (
    afterCount.length !== 2 ||
    JSON.stringify(afterCount[1].input) !==
      JSON.stringify({ action: "correct", revision: 1, goodPieces: 46 }) ||
    afterCount[1].recordId !== afterCount[0].recordId
  )
    throw new Error(`The correction is wrong: ${JSON.stringify(afterCount)}.`);
  const live = await productRow(butterName)
    .locator("output")
    .getAttribute("aria-live");
  if (live !== "polite") throw new Error("The count is not announced.");

  // A count that waits goes out at once when the page hides.
  await press(`One more ${butterName}`);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  const hiddenWrites = await writesOf();
  if (
    hiddenWrites.length !== 3 ||
    hiddenWrites[2].input.goodPieces !== 47 ||
    hiddenWrites[2].input.revision !== 2
  )
    throw new Error("The count did not go out when the page hid.");
  await productRow(butterName).getByText("Baked, 1 to waste").waitFor();

  // Another person corrects the bake while a count waits. The page reads the
  // new revision, and still sends the one of the press: it overwrites nothing.
  await press(`One less ${butterName}`);
  await page.evaluate((name) => window.bakePreview.other(name, 47), butterName);
  await press("Bake one tray of Pineapple financier");
  await press("Baked 12 Pineapple financier");
  await page
    .getByRole("button", { name: "Undo Pineapple financier", exact: true })
    .waitFor();
  await productRow(butterName)
    .getByRole("alert")
    .getByText(/changed this bake/)
    .waitFor();
  const staleWrite = (await writesOf()).at(-1);
  if (staleWrite.input.action !== "correct" || staleWrite.input.revision !== 3)
    throw new Error(
      `A count took a revision that the person did not see: ${JSON.stringify(staleWrite)}.`,
    );
  if (
    !(
      await productRow(butterName).locator("output").first().innerText()
    ).startsWith("47")
  )
    throw new Error("A count overwrote the correction of another person.");
  await page.waitForTimeout(600);
  await press("Undo Pineapple financier");
  await page
    .getByRole("button", {
      name: "Bake one tray of Pineapple financier",
      exact: true,
    })
    .waitFor();

  // A refused count shows the reason, and the row keeps the saved count.
  await setMode("sold");
  await press(`One less ${butterName}`);
  await productRow(butterName)
    .getByRole("alert")
    .getByText(/are sold/)
    .waitFor();
  const keptCount = await productRow(butterName).locator("output").innerText();
  if (!keptCount.startsWith("47"))
    throw new Error("A refused count stays on the row.");
  await setMode("answer");
  await press(`Undo ${butterName}`);
  await page
    .getByRole("button", { name: `Baked 48 ${butterName}`, exact: true })
    .waitFor();
  const undoWrite = (await writesOf()).at(-1);
  if (undoWrite.input.action !== "undo" || undoWrite.input.revision !== 4)
    throw new Error(`The undo is wrong: ${JSON.stringify(undoWrite)}.`);
  if (!(await focusIn(butterName)))
    throw new Error("The focus left the row after the undo.");

  // A save that fails stays in its row. Try again sends the same bake.
  await setMode("offline");
  await press(`Baked 24 ${oolongName}`);
  await productRow(oolongName).getByRole("alert").waitFor();
  await page.screenshot({ path: `${evidence}/bake-failed.png` });
  if (/Baked/.test(await productRow(oolongName).innerText()))
    throw new Error("A failed save reads as baked.");
  const failedWrite = (await writesOf()).at(-1);
  await press(`Try again: ${oolongName}`);
  await page.waitForFunction(
    (recordId) =>
      window.bakePreview.writes.filter((write) => write.recordId === recordId)
        .length === 2,
    failedWrite.recordId,
  );
  await productRow(oolongName).getByRole("alert").waitFor();
  await setMode("answer");
  await press(`Try again: ${oolongName}`);
  await productRow(oolongName).getByText("Baked", { exact: true }).waitFor();
  const retried = (await writesOf()).filter(
    (write) => write.recordId === failedWrite.recordId,
  );
  if (
    retried.length !== 3 ||
    retried.some(
      (write) =>
        JSON.stringify(write.input) !== JSON.stringify(failedWrite.input),
    )
  )
    throw new Error(`Try again sent another bake: ${JSON.stringify(retried)}.`);
  if (!(await focusIn(oolongName)))
    throw new Error("The focus left the row after Try again.");

  // A minute later a product below its level asks again, and its bake is in
  // the list of today with Undo. A product at its level offers one tray.
  await press(`Baked 12 Sesame financier`);
  await page.getByRole("button", { name: "Undo Sesame financier" }).waitFor();
  for (let pieces = 0; pieces < 6; pieces += 1)
    await press("One less Sesame financier");
  await productRow("Sesame financier").getByText("Baked, 6 to waste").waitFor();
  await page.evaluate(() => window.bakePreview.age(61_000));
  await press("Bake one tray of Pineapple financier");
  await press("Baked 12 Pineapple financier");
  await page
    .getByRole("button", { name: "Baked 12 Sesame financier", exact: true })
    .waitFor();
  const todayList = page.getByRole("region", {
    name: "Baked today",
    exact: true,
  });
  // A bake is counted when it is cool. The list of today has − and + too, and
  // the record stays in the list while the person counts.
  const sesameToday = todayList
    .getByRole("listitem")
    .filter({ hasText: "Sesame financier" });
  await sesameToday.getByText(/6 to waste/).waitFor();
  const sesameLess = sesameToday.getByRole("button", {
    name: /^One less Sesame financier, baked at /,
  });
  await sesameLess.focus();
  await page.keyboard.press("Enter");
  await sesameToday.getByText(/^Not saved yet, 7 to waste$/).waitFor();
  await sesameToday.getByText(/^[0-9].*, 7 to waste$/).waitFor();
  const cooled = (await writesOf()).at(-1);
  if (
    JSON.stringify(cooled.input) !==
    JSON.stringify({ action: "correct", revision: 2, goodPieces: 5 })
  )
    throw new Error(`The late count is wrong: ${JSON.stringify(cooled)}.`);
  if (!(await sesameLess.evaluate((node) => node === document.activeElement)))
    throw new Error("The focus left the list of today after a count.");
  await page
    .getByRole("button", { name: "Baked 12 Sesame financier", exact: true })
    .waitFor();
  await page.screenshot({ path: `${evidence}/bake-after.png`, fullPage: true });
  await sesameToday
    .getByRole("button", { name: /^Undo Sesame financier, baked at / })
    .focus();
  await page.waitForTimeout(600);
  await page.keyboard.press("Enter");
  await sesameToday.waitFor({ state: "detached" });
  if (
    (await page.evaluate(() => document.activeElement?.textContent)) !==
    "Baked today"
  )
    throw new Error("The focus left the list of today after an undo.");
  await productRow(oolongName)
    .getByText(/Enough\./)
    .waitFor();

  // When Pantry does not answer, the page says how old its numbers are.
  await setMode("down");
  await press("Baked 12 Sesame financier");
  await page
    .getByRole("status")
    .getByText(/Pantry does not answer\. These numbers are from /)
    .waitFor();
  await setMode("answer");

  // A phone, and a viewer who reads the numbers and has no control.
  await page.setViewportSize({ width: 390, height: 844 });
  await fits("390 pixels, after bakes");
  await page.goto(`${origin}/kitchen-preview.html?page=bakes&scenario=hand`);
  await productRow(butterName).getByText("48", { exact: true }).waitFor();
  await fits("390 pixels");
  await press(`Baked 48 ${butterName}`);
  await page.getByRole("button", { name: `Undo ${butterName}` }).waitFor();
  await fits("390 pixels, baked");
  await setMode("offline");
  await press(`Baked 24 ${oolongName}`);
  await productRow(oolongName).getByRole("alert").waitFor();
  await fits("390 pixels, a failed save");
  await page.screenshot({
    path: `${evidence}/bake-narrow-after.png`,
    fullPage: true,
  });
  await page.goto(
    `${origin}/kitchen-preview.html?page=bakes&scenario=hand&role=viewer`,
  );
  await page.getByText(/Your role reads the bakes/).waitFor();
  if (await productRow(butterName).getByRole("button").count())
    throw new Error("A viewer has a control on the Bake tab.");

  // A shop with a robot kitchen keeps its proposals and its authority.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(`${origin}/kitchen-preview.html?page=bakes`);
  await productRow(butterName)
    .getByRole("button", { name: "Open the proposal", exact: true })
    .click();
  await page.getByRole("heading", { name: "Proposals", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Approve bake", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByRole("combobox", { name: "Authority of Main kitchen", exact: true })
    .waitFor();
  checks.push(
    "The Bake tab records a bake by keyboard, corrects it once after the last press or when the page hides, undoes it, overwrites no count of another person, counts again later in the list of today, keeps a failed save in its row and sends the same bake again, says nothing is saved before the answer and how old its numbers are when Pantry does not answer, and fits 390 pixels; a viewer has no control, and a robot shop keeps its proposals and its authority.",
  );

  // The sidebar: eleven entries, and the pages of an entry as tabs under its
  // name. The headings "Pantry" and "Gantry" name the two groups of the shop.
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
    { name: "Bakes", title: "Bakes", tabs: [] },
    { name: "Menus", title: "Menus", tabs: [] },
    {
      name: "Products",
      title: "Products",
      tabs: ["Products", "Recipes", "Costs & margins"],
    },
    {
      name: "Stock",
      title: "Stock",
      tabs: ["Ingredients & supplies", "Purchasing", "Production requests"],
    },
    { name: "Simulator", title: "Simulator", tabs: [] },
    { name: "Devices", title: "Devices", tabs: [] },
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
  const headedGroups = [
    {
      name: "Pantry",
      sets: [["Orders", "Register", "Bakes"], ["Menus"], ["Products", "Stock"]],
    },
    { name: "Gantry", sets: [["Simulator", "Devices"]] },
  ];
  for (const group of headedGroups) {
    const region = sidebar.getByRole("region", {
      name: group.name,
      exact: true,
    });
    await region.getByText(group.name, { exact: true }).waitFor();
    // One list for each job of the shop, in the order of the sidebar.
    const lists = region.getByRole("list");
    const sets = [];
    for (const list of await lists.all())
      sets.push((await list.getByRole("link").allInnerTexts()).join("|"));
    if (sets.join(" / ") !== group.sets.map((set) => set.join("|")).join(" / "))
      throw new Error(`${group.name} holds ${sets.join(" / ")}.`);
  }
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
    "The sidebar opens eleven entries under the headings Pantry and Gantry; an entry with several pages shows them as tabs, a tab opens by keyboard, and nine tabs fit a narrow screen as one row with the open tab in view.",
  );

  return { status: "passed", checks, screenshots: evidence };
}
