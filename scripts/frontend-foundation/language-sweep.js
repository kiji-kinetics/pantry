// The English that a page still shows in Japanese (Plan 101). It opens the
// demo, chooses 日本語, then opens each page of the sidebar and lists each
// visible text, placeholder and accessible name that has Latin words and no
// Japanese. Product names and other example data are in the list too: the
// list is a measure for a person to read, not a pass or a fail. It opens its
// own tab, so no other journey's storage reaches it.
async function languageSweep(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const home = "/portal/demo-patisserie/shop";
  const context = await page.context().browser().newContext();
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1440, height: 1000 });
  await tab.goto(`${origin}/demo`);
  await tab.getByRole("heading", { level: 1 }).first().waitFor();
  await tab
    .locator(".identity-menu > summary")
    .locator("visible=true")
    .first()
    .click();
  // The demo loads the tab again, so that its shop starts in Japanese.
  const japaneseLoad = tab.waitForEvent("load");
  await tab.getByRole("radio", { name: "日本語", exact: true }).check();
  await japaneseLoad;
  const pages = {};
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
    "inventory",
    "suppliers",
    "production-requests",
    "workflow-simulator",
    "devices",
    "inbox",
    "agents",
    "agents?view=activity",
    "agents?view=schedules",
    "knowledge",
    "integrations",
    "checkout",
    "terminals",
    "vault",
    "api-keys",
    "webhooks",
    "jev",
    "billing",
    "access",
    "settings",
  ]) {
    await tab.goto(`${origin}${home}${name === "" ? "" : `/${name}`}`);
    await tab.waitForTimeout(name === "workflow-simulator" ? 6_000 : 2_500);
    pages[name || "today"] = await tab.evaluate(() => {
      const latin = /[A-Za-z]{2,}/u;
      const japanese = /[぀-ヿ㐀-鿿]/u;
      const found = new Map();
      const add = (text) => {
        const value = text.replaceAll(/\s+/gu, " ").trim();
        if (value.length < 2 || !latin.test(value) || japanese.test(value))
          return;
        found.set(value, (found.get(value) ?? 0) + 1);
      };
      const shown = (element) =>
        element !== null &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden";
      const root = document.getElementById("portal-content") ?? document.body;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (shown(node.parentElement)) add(node.textContent ?? "");
      for (const element of root.querySelectorAll(
        "[placeholder], [aria-label], [title]",
      )) {
        if (!shown(element)) continue;
        for (const attribute of ["placeholder", "aria-label", "title"]) {
          const value = element.getAttribute(attribute);
          if (value !== null) add(value);
        }
      }
      return [...found.keys()].sort();
    });
  }
  await context.close();
  const counts = Object.fromEntries(
    Object.entries(pages).map(([name, texts]) => [name, texts.length]),
  );
  return {
    status: "passed",
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    counts,
    pages,
  };
}
