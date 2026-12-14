async (page) => {
  // The consumption tax return of a year whose input tax counts only in part
  // (Plan 113), on the Returns sheet of the Books page, in a real browser
  // against a local Worker with its own D1 and ledger engine. Run it with
  //   node scripts/plan-111/run-browser.mjs \
  //     --journey scripts/plan-113/browser-partial-credit.js \
  //     --entry /books-preview.html --artifacts output/playwright/plan-113
  //
  // The fixture's company books (from April 2026, the general method) hold
  // purchases of supplies and no sale: the ratio of the taxable sales is 0%.
  // 1. The consumption tax return shows its forms and a refund, not a stop
  //    that names an accountant; the form of the uses lists Supplies, for
  //    the taxable sales only.
  // 2. The person gives Supplies the use of both kinds of sales and saves:
  //    with the ratio 0%, nothing counts, and the refund goes.
  // 3. The person gives it back the use of the taxable sales: the refund of
  //    step 1 comes back.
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
  /** A picture of the totals, and one of the form of the uses. */
  async function capture(name) {
    await page.screenshot({ path: `${artifacts}/${name}.png` });
    await uses.scrollIntoViewIfNeeded();
    await uses.screenshot({ path: `${artifacts}/${name}-uses.png` });
    await page.evaluate(() => window.scrollTo(0, 0));
    captures.push(`${name}.png`, `${name}-uses.png`);
  }
  /** The rows of the totals of the return: name, amount and the word of its sign. */
  const totals = () =>
    page
      .locator(".books-return-totals")
      .first()
      .evaluate((list) => {
        const rows = [];
        let row = null;
        for (const node of list.children) {
          if (node.tagName === "DT") {
            row = { name: node.textContent ?? "", cells: [] };
            rows.push(row);
          } else if (row !== null) row.cells.push(node.textContent ?? "");
        }
        return rows;
      });
  const totalOf = async () =>
    (await totals()).find((row) => row.name.includes("total")) ?? null;
  const uses = page.getByRole("form", {
    name: "Use of the purchases (個別対応方式)",
  });
  async function chooseUse(label) {
    await uses.getByRole("combobox").first().click();
    await page.getByRole("option", { name: label }).click();
    await uses.getByRole("button", { name: "Save" }).click();
    await uses
      .getByText("The facts are saved. The return shows them.")
      .waitFor({ state: "visible" });
  }

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${PORTAL}/books-preview.html?organisation=${fixtures.organisationId}&live=1`,
  );
  await page
    .getByRole("group", { name: "Sheets of the books" })
    .getByRole("button", { name: /^Returns/ })
    .click();

  // 1. The return of the year with no sales.
  await page
    .locator(".books-return-totals")
    .first()
    .waitFor({ state: "visible" });
  const stop = await page.locator(".books-return-stop").count();
  check("the return shows forms, not a stop", stop === 0, { stop });
  const page1 = await page.locator("main").innerText();
  check(
    "no text names an accountant",
    !/accountant|税理士/u.test(page1),
    page1.match(/.{0,80}(accountant|税理士).{0,80}/u)?.[0] ?? null,
  );
  await uses.waitFor({ state: "visible" });
  const trigger = uses.getByRole("combobox").first();
  const firstUse = {
    label: await trigger.getAttribute("aria-label"),
    value: await trigger.innerText(),
  };
  check(
    "Supplies are for the taxable sales only",
    firstUse.label?.startsWith("Use of Supplies") &&
      firstUse.value.includes("For the taxable sales only"),
    firstUse,
  );
  const refund = await totalOf();
  check(
    "the return gives a refund",
    refund !== null &&
      refund.cells.some((cell) => cell.includes("refund")) &&
      !/^¥0$/u.test(refund.cells[0] ?? ""),
    refund,
  );
  await capture("returns-no-sales-refund");

  // 2. Both kinds of sales: nothing counts at the ratio 0%.
  await chooseUse("For both kinds of sales (共通して要する)");
  const none = await totalOf();
  check(
    "the common use credits nothing",
    none !== null &&
      (none.cells[0] ?? "").replace(/\s/gu, "") === "¥0" &&
      !none.cells.some((cell) => cell.includes("refund")),
    none,
  );
  await capture("returns-common-use");

  // 3. Back to the taxable sales: the refund of step 1 comes back.
  await chooseUse("For the taxable sales only (課税売上げにのみ要する)");
  const back = await totalOf();
  check(
    "the refund comes back",
    JSON.stringify(back) === JSON.stringify(refund),
    { back, refund },
  );
  return { result: "passed", checks, captures, refund, none };
};
