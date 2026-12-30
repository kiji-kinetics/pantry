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
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${artifacts}/${name}.png` });
    captures.push(`${name}.png`);
  }
  const cell = (row, column) =>
    page.locator(
      `.books-setup [data-sheet-row='${row}'][data-sheet-col='${column}']`,
    );
  const bank = (row) =>
    page.locator(
      `.books-setup input[data-sheet-row='${row}'][data-sheet-col='sub']`,
    );
  const chooseAccount = async (row, search, name) => {
    await cell(row, "account").click();
    await page.getByPlaceholder("Search the accounts").fill(search);
    await page.getByRole("option", { name, exact: true }).click();
  };

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${PORTAL}/books-preview.html?organisation=${fixtures.freshOrganisationId}&live=1`,
  );
  await page.evaluate(() => {
    document.documentElement.dataset.pantryTheme = "paper";
    document.documentElement.dataset.portalTheme = "light";
  });
  const submit = page.getByRole("button", { name: "Set up the books" });
  await submit.waitFor({ state: "visible" });

  check(
    "the line of 普通預金 asks for its bank",
    (await bank(0).getAttribute("aria-label")) === "Bank" &&
      (await bank(0).getAttribute("placeholder")) === "Name of the bank",
  );
  check("the capital line asks for no bank", (await bank(1).count()) === 0);
  await bank(0).fill("三井住友銀行 本店");
  await cell(0, "debit").fill("600000");
  await cell(1, "credit").fill("1000000");
  await page.getByRole("button", { name: "Add a line" }).click();
  check("a new line asks for no bank", (await bank(2).count()) === 0);
  await chooseAccount(2, "Ordinary", "Ordinary deposits");
  await bank(2).fill("みずほ");
  await chooseAccount(2, "Cash", "Cash");
  check(
    "a change of the account clears the bank",
    (await bank(2).count()) === 0,
  );
  await chooseAccount(2, "Ordinary", "Ordinary deposits");
  check("the bank comes back empty", (await bank(2).inputValue()) === "");
  await bank(2).fill("ゆうちょ銀行");
  await cell(2, "debit").fill("400000");
  await page
    .getByText("The debits and the credits agree.")
    .waitFor({ state: "visible" });
  const fits = await bank(0).evaluate(
    (field) => field.scrollWidth <= field.clientWidth,
  );
  check("the name of the bank fits its field", fits);
  await capture("setup-two-banks");

  await submit.click();
  await page
    .getByRole("group", { name: "Sheets of the books" })
    .waitFor({ state: "visible" });
  const journal = page.locator(".books-journal");
  await journal.getByText("三井住友銀行 本店").first().waitFor();
  const shown = await journal.evaluate((each) => each.innerText);
  check(
    "the journal shows each bank on its opening line",
    shown.includes("三井住友銀行 本店") &&
      shown.includes("ゆうちょ銀行") &&
      !shown.includes("みずほ"),
    shown.slice(0, 600),
  );
  await capture("journal-opening-banks");
  return { result: "passed", checks, captures };
};
