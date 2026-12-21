// A gift order in the Portal (Plan 190 phase 2), on the demo at /demo. Staff
// see the gift on the Order queue ticket, in the Orders list and on the order
// page. The packing slip of the gift order prints with no price and no total,
// on A4, and "Print card" prints the buyer's message alone on a card of
// 100 mm × 148 mm. The packing slip of an order that is no gift prints its
// prices and its total. In 日本語 the slip is the 納品書 with the same facts.
//
// The browser prints to a PDF, so the files are the paper that staff get:
// output/plan-190/gift-packing-slip.pdf, gift-card.pdf, packing-slip.pdf and
// gift-packing-slip-ja.pdf. `texts` holds what each paper says. It opens its
// own tab, so no other journey's storage or clock reaches it.
async function packingSlipJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/plan-190";
  const shop = `${origin}/portal/demo-patisserie/shop`;
  const context = await page.context().browser().newContext();
  const tab = await context.newPage();
  // The journey has no printer: each call of the print dialog is counted.
  await tab.addInitScript(() => {
    globalThis.printCalls = 0;
    window.print = () => {
      globalThis.printCalls += 1;
    };
  });
  const problems = [];
  const checks = [];
  const texts = {};
  const expect = (condition, message) => {
    if (condition) checks.push(message);
    else problems.push(message);
  };
  const printCalls = () => tab.evaluate(() => globalThis.printCalls);
  /** What the printer gets: the text of the page under the print styles. */
  const paper = async (name) => {
    await tab.emulateMedia({ media: "print" });
    const text = await tab.evaluate(() => document.body.innerText.trim());
    // The PDF ends the print, as a closed print dialog does.
    await tab.pdf({
      path: `${artifacts}/${name}.pdf`,
      preferCSSPageSize: true,
    });
    await tab.emulateMedia({ media: "screen" });
    texts[name] = text;
    return text;
  };
  const priced = (text) =>
    /[¥￥]|\bTotal\b|Subtotal|Unit price|Amount/u.test(text);
  const openSlip = async (label) => {
    await tab.getByRole("link", { name: label, exact: true }).click();
    await tab.locator(".packing-slip-sheet").waitFor({ timeout: 15_000 });
  };

  await tab.setViewportSize({ width: 1440, height: 1100 });
  await tab.goto(`${origin}/demo`);
  await tab.getByRole("heading", { level: 1, name: "Today" }).waitFor();

  // Today: the Pack row says that some of the orders are gifts.
  const pack = await tab
    .getByText(/orders to pack/u)
    .first()
    .locator("xpath=ancestor::li[1]")
    .innerText();
  expect(
    /\d+ gifts?/u.test(pack),
    `The Pack row of Today names no gift: ${pack}`,
  );

  // The Order queue: the ticket of the gift has the gift line, where the
  // noshi goes and the card of the buyer.
  await tab.goto(`${shop}/order-queue`);
  const ticket = tab
    .locator(".order-ticket")
    .filter({ hasText: "Gift · 御礼 · Tanaka" })
    .first();
  await ticket.waitFor({ timeout: 15_000 });
  const code = await ticket.getAttribute("data-code");
  const ticketText = await ticket.locator(".order-ticket-gift").innerText();
  texts.ticket = ticketText;
  expect(
    ticketText.includes("On the wrapping (外のし)") &&
      ticketText.includes("Please enjoy these with your family."),
    `The ticket of the gift lacks the place of the noshi or the card: ${ticketText}`,
  );
  await ticket.screenshot({ path: `${artifacts}/gift-ticket.png` });

  // Orders: one Gift column, and no column for each part of a gift.
  await tab.goto(`${shop}/orders`);
  const row = tab
    .getByRole("row")
    .filter({ hasText: `Order ${code}` })
    .first();
  await row.waitFor({ timeout: 15_000 });
  const headers = await tab
    .getByRole("columnheader")
    .evaluateAll((cells) => cells.map((cell) => cell.innerText.trim()));
  expect(
    headers.includes("Gift") &&
      !headers.some((header) => /message|noshi/iu.test(header)),
    `The Orders list has the columns ${headers.join(", ")}.`,
  );
  expect(
    (await row.innerText()).includes("御礼 · Tanaka"),
    "The Gift column of the gift order does not say 御礼 · Tanaka.",
  );
  // An order that is no gift, for the slip with prices.
  const plainName = await tab
    .getByRole("row")
    .filter({ hasText: /Order [A-Z]-\d+/u })
    .filter({ hasNotText: /御礼|Card message/u })
    .first()
    .getByRole("link")
    .first()
    .innerText();

  // The order page: the Gift section, and the button to the packing slip.
  await row.getByRole("link").first().click();
  const section = tab.locator(".commerce-order-gift");
  await section.waitFor({ timeout: 15_000 });
  await tab.getByText("On the wrapping (外のし)").first().waitFor();
  texts.orderPage = await section.innerText();
  expect(
    ["御礼 (Thank you)", "Tanaka", "On the wrapping (外のし)"].every((fact) =>
      texts.orderPage.includes(fact),
    ) && /this year\.\nPlease enjoy/u.test(texts.orderPage),
    `The Gift section of the order page is not complete: ${texts.orderPage}`,
  );
  expect(
    (await tab.locator(".commerce-record").innerText()).match(/Tanaka/gu)
      ?.length === 1,
    "The order page shows the gift a second time in Details.",
  );
  await tab.screenshot({
    path: `${artifacts}/gift-order-page.png`,
    fullPage: true,
  });

  // The packing slip of the gift: no price and no total on the paper.
  await openSlip("Packing slip");
  expect(
    tab.url().endsWith("/packing-slip") &&
      (await tab.title()).startsWith("Packing slip · "),
    `The packing slip has the address ${tab.url()} and the title ${await tab.title()}.`,
  );
  await tab.screenshot({
    path: `${artifacts}/gift-packing-slip.png`,
    fullPage: true,
  });
  await tab.getByRole("button", { name: "Print", exact: true }).click();
  await tab.waitForTimeout(200);
  expect((await printCalls()) === 1, "Print does not open the print dialog.");
  const giftSlip = await paper("gift-packing-slip");
  expect(
    !priced(giftSlip),
    `The packing slip of the gift shows a price: ${giftSlip}`,
  );
  expect(
    [
      "Demo Pâtisserie",
      "Packing slip",
      code,
      "Qty",
      "御礼 (Thank you)",
      "Tanaka",
    ]
      .concat(["On the wrapping (外のし)"])
      .every((fact) => giftSlip.includes(fact)),
    `The packing slip of the gift is not complete: ${giftSlip}`,
  );
  expect(
    !giftSlip.includes("Back to the order") && !giftSlip.includes("Print"),
    "The printed slip shows a button of the page.",
  );
  // The slip has the number that the buyer has, one time, and no identifier
  // of the system.
  expect(
    giftSlip.split(code).length === 2 && !/order_/u.test(giftSlip),
    `The packing slip does not show the buyer's number alone: ${giftSlip}`,
  );

  // The card: the message of the buyer alone, on a card.
  await tab.getByRole("button", { name: "Print card", exact: true }).click();
  await tab.waitForTimeout(200);
  expect(
    (await printCalls()) === 2,
    "Print card does not open the print dialog.",
  );
  const card = await paper("gift-card");
  expect(
    card ===
      "Thank you for all your help this year.\nPlease enjoy these with your family.",
    `The card does not hold the message alone: ${card}`,
  );

  // The slip of an order that is no gift has its prices and its total.
  await tab.goto(`${shop}/orders`);
  await tab.getByRole("link", { name: plainName, exact: true }).first().click();
  await openSlip("Packing slip");
  expect(
    (await tab.getByRole("button", { name: "Print card" }).count()) === 0,
    "An order that is no gift offers a card.",
  );
  const plainSlip = await paper("packing-slip");
  expect(
    /¥[\d,]+/u.test(plainSlip) &&
      plainSlip.includes("Unit price") &&
      /\bTotal\b/u.test(plainSlip) &&
      !plainSlip.includes("Noshi"),
    `The packing slip of an order that is no gift lacks its prices: ${plainSlip}`,
  );

  // 日本語: the same slip is the 納品書.
  await tab
    .locator(".identity-menu > summary")
    .locator("visible=true")
    .first()
    .click();
  const japaneseLoad = tab.waitForEvent("load");
  await tab.getByRole("radio", { name: "日本語", exact: true }).check();
  await japaneseLoad;
  await tab.goto(`${shop}/order-queue`);
  const japaneseTicket = tab
    .locator(".order-ticket")
    .filter({ hasText: "ギフト · 御礼 · 田中" })
    .first();
  await japaneseTicket.waitFor({ timeout: 15_000 });
  const japaneseCode = await japaneseTicket.getAttribute("data-code");
  texts.ticketJa = await japaneseTicket
    .locator(".order-ticket-gift")
    .innerText();
  await tab.goto(`${shop}/orders`);
  await tab
    .getByRole("row")
    .filter({ hasText: `注文 ${japaneseCode}` })
    .first()
    .getByRole("link")
    .first()
    .click();
  await openSlip("納品書");
  const japaneseSlip = await paper("gift-packing-slip-ja");
  expect(
    [
      "納品書",
      "数量",
      "御礼",
      "田中",
      "外のし（包装紙の外側）",
      "メッセージカード",
    ].every((fact) => japaneseSlip.includes(fact)) &&
      !/[¥￥]|合計|単価|金額/u.test(japaneseSlip) &&
      !/Thank you|Noshi|Packing slip/u.test(japaneseSlip),
    `The 納品書 of the gift is not complete, or shows a price or English: ${japaneseSlip}`,
  );

  await context.close();
  return {
    status: problems.length === 0 ? "passed" : "failed",
    problems,
    checks,
    texts,
  };
}
