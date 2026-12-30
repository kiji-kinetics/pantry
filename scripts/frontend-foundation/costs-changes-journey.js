async function costsChangesJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/playwright/demo";
  const context = await page.context().browser().newContext();
  const tab = await context.newPage();
  await tab.addInitScript(() => {
    const lab = {
      sockets: [],
      price: null,
      reads: 0,
      readDelays: [],
      saves: 0,
      answerSave: null,
    };
    globalThis.costsLab = lab;
    const define = Object.defineProperty;
    Object.defineProperty = function (target, key, descriptor) {
      if (
        target === window &&
        key === "WebSocket" &&
        typeof descriptor?.value === "function"
      ) {
        const Socket = descriptor.value;
        descriptor = {
          ...descriptor,
          value: new Proxy(Socket, {
            construct(type, args, newTarget) {
              const socket = Reflect.construct(type, args, newTarget);
              if (String(args[0]).includes("/commerce/costs/sheet/socket"))
                lab.sockets.push(socket);
              return socket;
            },
          }),
        };
      }
      return define.call(this, target, key, descriptor);
    };
    let demoFetch = window.fetch;
    define(window, "fetch", {
      configurable: true,
      get: () => async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
          location.origin,
        );
        const method = (init?.method ?? "GET").toUpperCase();
        if (!url.pathname.endsWith("/commerce/costs"))
          return demoFetch(input, init);
        if (method === "POST") {
          lab.saves += 1;
          const answer = await new Promise((resolve) => {
            lab.answerSave = resolve;
          });
          return Response.json(answer.body, { status: answer.status });
        }
        lab.reads += 1;
        const price = lab.price;
        const delay = lab.readDelays.shift() ?? 0;
        const response = await demoFetch(input, init);
        const body = await response.json();
        if (price !== null)
          for (const product of body.products) product.priceMinor = price;
        if (delay > 0) await new Promise((done) => setTimeout(done, delay));
        return Response.json(body, { status: response.status });
      },
      set: (value) => {
        demoFetch = value;
      },
    });
  });
  const problems = [];
  const expect = (condition, message) => {
    if (!condition) problems.push(message);
  };
  const pricesTab = tab.getByRole("tab", { name: /Prices/u });
  const prices = async () => (await pricesTab.textContent()).trim();
  const secondPersonSaves = (priceMinor) =>
    tab.evaluate((price) => {
      globalThis.costsLab.price = price;
      const frame = JSON.stringify({
        protocolVersion: "costs_sheet_sync.v1",
        kind: "changed",
      });
      for (const socket of globalThis.costsLab.sockets) socket.deliver(frame);
    }, priceMinor);
  const lab = () =>
    tab.evaluate(() => ({
      reads: globalThis.costsLab.reads,
      saves: globalThis.costsLab.saves,
      sockets: globalThis.costsLab.sockets.length,
    }));

  await tab.setViewportSize({ width: 1440, height: 1100 });
  await tab.goto(`${origin}/portal/demo-patisserie/shop/costs`);
  await pricesTab.waitFor();
  await tab.waitForTimeout(1_500);
  const first = await prices();
  expect(
    (await lab()).sockets === 1,
    "The Costs page opened no socket of its room.",
  );

  const packPrice = tab.locator(
    '[data-sheet-key="supply:inventory_cultured_butter:packPriceMajor"] input',
  );
  await packPrice.fill("1100");
  await packPrice.press("Tab");
  await tab.getByRole("button", { name: /^Save/u }).click();
  await tab.waitForFunction(() => globalThis.costsLab.saves === 1);
  await secondPersonSaves(999);
  await tab.waitForTimeout(1_000);
  const readsDuringSave = (await lab()).reads;
  await tab.evaluate(() =>
    globalThis.costsLab.answerSave({
      status: 409,
      body: { ok: false, error: "stale_resource_revision" },
    }),
  );
  await tab.waitForTimeout(2_000);
  const afterRefusal = await prices();
  expect(
    afterRefusal.endsWith("¥999 a piece"),
    `After the refused save the page shows "${afterRefusal}", not the second person's ¥999.`,
  );
  await tab.screenshot({ path: `${artifacts}/costs-after-refused-save.png` });

  await tab.evaluate(() => {
    globalThis.costsLab.readDelays = [1_500];
  });
  const readsBefore = (await lab()).reads;
  await secondPersonSaves(777);
  await tab.waitForTimeout(600);
  await secondPersonSaves(888);
  await tab.waitForTimeout(3_000);
  const newest = await prices();
  const readsOfTwoSaves = (await lab()).reads - readsBefore;
  expect(
    readsOfTwoSaves === 2,
    `The two saves gave ${readsOfTwoSaves} reads, not 2 (the journey needs the older read to answer last).`,
  );
  expect(
    newest.endsWith("¥888 a piece"),
    `After two saves the page shows "${newest}", not the newest ¥888.`,
  );
  await tab.screenshot({ path: `${artifacts}/costs-newest-read.png` });
  await context.close();
  return {
    status: problems.length === 0 ? "passed" : "failed",
    problems,
    prices: { first, afterRefusal, newest },
    readsDuringSave,
    readsOfTwoSaves,
  };
}
