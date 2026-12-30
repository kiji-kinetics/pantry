async (page) => {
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
  async function capture(name) {
    await page.screenshot({ path: `${artifacts}/${name}.png` });
    await uses.scrollIntoViewIfNeeded();
    await uses.screenshot({ path: `${artifacts}/${name}-uses.png` });
    await page.evaluate(() => window.scrollTo(0, 0));
    captures.push(`${name}.png`, `${name}-uses.png`);
  }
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

  await chooseUse("For the taxable sales only (課税売上げにのみ要する)");
  const back = await totalOf();
  check(
    "the refund comes back",
    JSON.stringify(back) === JSON.stringify(refund),
    { back, refund },
  );
  return { result: "passed", checks, captures, refund, none };
};
