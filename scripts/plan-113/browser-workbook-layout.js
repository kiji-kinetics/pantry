async (page) => {
  // The layout of the Books workbook, in a real browser against a local
  // Worker with its own D1 and ledger engine. Run it with
  //   node scripts/plan-111/run-browser.mjs \
  //     --journey scripts/plan-113/browser-workbook-layout.js \
  //     --entry /books-preview.html --artifacts output/playwright/books-layout
  //
  // The fixture's company books (from April 2026) hold entries, a bill and
  // purchases, and no row that waits.
  // 1. The sheet tabs share the heading row with the gear of the settings,
  //    Add a receipt and New entry; the month switch and the search of the
  //    journal share the toolbar. The bar of a cell shows under the grid
  //    when a cell is selected, so no row moves.
  // 2. Add a receipt is a dialog: the file first, then who paid, with the
  //    last answer chosen at the next receipt. The receipt waits in the
  //    journal: its bar says what to check first and keeps the two
  //    decisions together.
  // 3. The gear opens the Settings, which change the rule of the receipts
  //    and adopt the office rule in place.
  // 4. Pay bills is a dialog in the middle of the window, not a drawer.
  // 5. The Close sheet opens at the first month that can close, with the
  //    work of the month end. Its close asks in a dialog; a refused close
  //    names its checks on the sheet. The close of the year follows, with
  //    no button while a check is open.
  // 6. The Year sheet shows the statements with a year switch; the next tax
  //    date of the toolbar opens each date.
  // 7. The Returns sheet asks one question before the six amounts.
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
  const box = async (locator) => {
    await locator.waitFor({ state: "visible" });
    return locator.boundingBox();
  };
  const middle = (b) => b.y + b.height / 2;
  const sheets = page.getByRole("group", { name: "Sheets of the books" });
  const sheet = (name) =>
    sheets.getByRole("button", { name: new RegExp(`^${name}`, "u") });
  const noDrawer = async () =>
    page.evaluate(() => document.querySelector("dialog.side-drawer") === null);
  const dialog = (name) => page.getByRole("dialog", { name });
  const gear = page.getByRole("button", { name: "Settings", exact: true });
  const reset = page.getByRole("button", { name: "Back to default" });

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${PORTAL}/books-preview.html?organisation=${fixtures.organisationId}&live=1`,
  );
  // The pictures show the Portal's own look: Paper, light.
  await page.evaluate(() => {
    document.documentElement.dataset.pantryTheme = "paper";
    document.documentElement.dataset.portalTheme = "light";
  });

  // 1. The heading row and the toolbar.
  const tabs = await box(sheets);
  const newEntry = await box(page.getByRole("button", { name: "New entry" }));
  check(
    "the tabs and New entry share the heading row",
    Math.abs(middle(tabs) - middle(newEntry)) < 12,
    { tabs, newEntry },
  );
  const month = await box(page.getByRole("combobox", { name: "Month" }));
  const search = await box(page.getByLabel("Search the journal"));
  check(
    "the month switch and the search share the toolbar",
    Math.abs(middle(month) - middle(search)) < 12 && month.y > newEntry.y,
    { month, search },
  );
  check("no Back to default with no change", (await reset.count()) === 0);
  const gridHeight = await page.evaluate(() =>
    parseFloat(
      getComputedStyle(document.querySelector(".books-journal .crm-scroll"))
        .maxBlockSize,
    ),
  );
  check(
    "the journal can take the height of the window",
    gridHeight > 600,
    gridHeight,
  );

  // The bar of a cell shows under the grid, and no row moves.
  check(
    "no cell bar before a cell is selected",
    (await page.locator(".books-journal .sheet-bar").count()) === 0,
  );
  const cell = page
    .locator(".books-journal [data-sheet-row='0'][data-sheet-col]")
    .first();
  const before = await box(cell);
  await cell.click();
  const cellBar = await box(page.locator(".books-journal .sheet-bar"));
  const after = await box(cell);
  const grid = await box(page.locator(".books-journal .crm-table"));
  check(
    "the cell bar shows under the grid and the row stays",
    Math.abs(before.y - after.y) < 1 && cellBar.y >= grid.y + grid.height - 1,
    { before, after, cellBar, grid },
  );
  const filter = page.getByRole("button", { name: "Show reversed entries" });
  await filter.click();
  check(
    "the filter of the reversed entries stays pressed",
    (await filter.getAttribute("aria-pressed")) === "true",
  );
  await filter.click();
  await capture("journal-cell-bar");

  // 2. A receipt in a dialog, and the row that waits.
  const png = {
    name: "receipt.png",
    mimeType: "image/png",
    // A 1×1 PNG: the receipt waits, because nothing reads it here.
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64",
    ),
  };
  await sheet("Accounts").click();
  await page.getByRole("button", { name: "Add a receipt" }).click();
  const receipt = dialog("Add a receipt");
  await receipt.waitFor({ state: "visible" });
  const drop = await box(receipt.locator(".books-drop"));
  const paid = await box(receipt.getByRole("group", { name: "Who paid" }));
  check("the file comes before who paid", drop.y + drop.height <= paid.y, {
    drop,
    paid,
  });
  check(
    "the dialog has no rule of the receipts",
    (await receipt.getByText(/posts by itself/u).count()) === 0,
  );
  check(
    "the page stays under the dialog",
    (await sheet("Accounts").getAttribute("aria-pressed")) === "true",
  );
  await receipt.getByText("From the drawer", { exact: true }).click();
  await capture("receipt-dialog");
  await receipt.locator(".books-drop-input").setInputFiles(png);
  const bar = page.locator(".books-waiting-bar").first();
  await bar.waitFor({ state: "visible", timeout: 20000 });
  check(
    "the dialog closed and the journal shows the row",
    (await receipt.count()) === 0 || !(await receipt.isVisible()),
  );
  const barBox = await box(bar);
  const reason = await box(bar.locator(".books-waiting-reason"));
  const confirm = await box(bar.getByRole("button", { name: "Confirm" }));
  const aside = await box(
    bar.getByRole("button", { name: "Not for the shop" }),
  );
  check(
    "the bar says first what to check",
    reason.y + reason.height <= confirm.y,
    { reason, confirm },
  );
  check(
    "the two decisions stay together at the end of the bar",
    Math.abs(middle(confirm) - middle(aside)) < 4 &&
      aside.x < confirm.x &&
      barBox.x + barBox.width - (confirm.x + confirm.width) < 32,
    { barBox, confirm, aside },
  );
  await capture("journal-waiting-row");
  await page.getByRole("button", { name: "Close the document" }).click();
  // A typed change brings Back to default, and Back to default removes it.
  const number = bar.getByLabel("T-number");
  await number.fill("T1234567890123");
  await reset.waitFor({ state: "visible" });
  await reset.click();
  await reset.waitFor({ state: "detached" });
  check(
    "Back to default removes the typed change and goes",
    (await number.inputValue()) === "",
    await number.inputValue(),
  );
  await page.getByRole("button", { name: "Add a receipt" }).click();
  await receipt.waitFor({ state: "visible" });
  check(
    "the next receipt starts with the last answer",
    await receipt.getByRole("radio", { name: "From the drawer" }).isChecked(),
  );
  await page.keyboard.press("Escape");
  await receipt.waitFor({ state: "hidden" });

  // 3. The Settings behind the gear.
  check("the Settings have no tab", (await sheet("Settings").count()) === 0);
  const gearBox = await box(gear);
  check(
    "the gear is in the heading row",
    Math.abs(middle(gearBox) - middle(newEntry)) < 12,
    gearBox,
  );
  await gear.click();
  await page
    .getByRole("heading", { name: "Receipts" })
    .waitFor({ state: "visible" });
  check(
    "the gear stays pressed on the Settings",
    (await gear.getAttribute("aria-pressed")) === "true",
  );
  await page.getByText("Never", { exact: true }).click();
  await page
    .getByRole("radio", { name: "Never" })
    .and(page.locator(":checked"))
    .waitFor({ state: "attached" });
  await page.getByLabel("Business name").fill("Sheet acceptance");
  await page.getByLabel("Checks each photo (管理責任者)").fill("Owner");
  await page.getByLabel("Takes the photos (作業担当者)").fill("Other");
  await page.getByRole("button", { name: "Adopt the rule" }).click();
  await page
    .locator(".books-settings-group", { hasText: "Office rule from" })
    .waitFor({ state: "visible" });
  check("the settings open no drawer", await noDrawer());
  await capture("settings");
  await sheet("Documents").click();
  const ruleLine = page.locator("p.books-office-rule");
  await ruleLine.waitFor({ state: "visible" });
  check(
    "the Documents sheet says the rule",
    /Office rule from/u.test(await ruleLine.innerText()),
    await ruleLine.innerText(),
  );

  // 4. Pay bills in a dialog.
  await sheet("Accounts").click();
  await page.getByRole("button", { name: /^Pay /u }).first().click();
  const pay = dialog("Pay bills");
  const payBox = await box(pay);
  check(
    "Pay bills is a dialog in the middle of the window",
    (await noDrawer()) &&
      payBox.x > 200 &&
      payBox.x + payBox.width < 1240 &&
      payBox.y > 20,
    payBox,
  );
  await capture("pay-bills-dialog");
  await page.keyboard.press("Escape");
  await pay.waitFor({ state: "hidden" });

  // 5. The Close sheet: the first month that can close, then the year.
  await sheet("Journal").click();
  check(
    "the journal has no month-end work",
    (await page.getByRole("button", { name: "Post the payouts" }).count()) ===
      0,
  );
  const monthSwitch = page.getByRole("combobox", { name: "Month" });
  check(
    "the journal shows the month of today",
    /December 2026/u.test(await monthSwitch.innerText()),
    await monthSwitch.innerText(),
  );
  await sheet("Close").click();
  await page
    .getByRole("button", { name: "Close April 2026…" })
    .waitFor({ state: "visible" });
  check(
    "the Close sheet opens at the first month that can close",
    /April 2026/u.test(await monthSwitch.innerText()),
    await monthSwitch.innerText(),
  );
  const payouts = await box(
    page.getByRole("button", { name: "Post the payouts" }),
  );
  const closeMonth = await box(monthSwitch);
  check(
    "the Close sheet has the month-end work beside the month",
    Math.abs(middle(payouts) - middle(closeMonth)) < 12,
    { payouts, closeMonth },
  );
  await capture("close-month");
  const yearClose = page.getByRole("region", {
    name: /^The close of the Business year/u,
  });
  await yearClose.waitFor({ state: "visible" });
  const monthButton = await box(
    page.getByRole("button", { name: "Close April 2026…" }),
  );
  const yearBox = await box(yearClose);
  check(
    "the close of the year follows the close of the month",
    yearBox.y > monthButton.y,
    { yearBox, monthButton },
  );
  check(
    "the year has no close button before its end",
    (await page.getByRole("button", { name: "Close the year…" }).count()) ===
      0 &&
      /The year can close after Mar 31, 2027/u.test(
        await yearClose.innerText(),
      ),
    await yearClose.innerText(),
  );
  await yearClose.scrollIntoViewIfNeeded();
  await capture("close-year");
  await page.locator(".books-close-count").fill("0");
  await page.getByRole("button", { name: "Close April 2026…" }).click();
  const ask = dialog("Close April 2026?");
  await ask.waitFor({ state: "visible" });
  check(
    "the close asks in a dialog with its last numbers",
    /never opens again/u.test(await ask.innerText()) &&
      /Cash in the safe, counted/u.test(await ask.innerText()),
    await ask.innerText(),
  );
  await capture("close-month-dialog");
  await ask.getByRole("button", { name: "Close the month" }).click();
  await page.locator(".books-close-refused").waitFor({ state: "visible" });
  await ask.waitFor({ state: "hidden" });
  check("a refused close names its checks on the sheet, with no dialog", true);

  // 6. The Year sheet and the next tax date.
  await sheet("Year").click();
  await page
    .getByRole("heading", { name: "Balance sheet (貸借対照表)" })
    .waitFor({ state: "visible" });
  check(
    "the Year sheet has the statements and no close",
    (await page.getByRole("button", { name: "Close the year…" }).count()) ===
      0 &&
      (await page
        .getByRole("heading", { name: "Before the close" })
        .count()) === 0 &&
      (await page.getByRole("heading", { name: "Next dates" }).count()) === 0,
  );
  check(
    "the Year sheet has a year switch and no month switch",
    (await monthSwitch.count()) === 0 &&
      (await page.getByRole("button", { name: "The year before" }).count()) ===
        1 &&
      (await page.getByRole("button", { name: "The year after" }).count()) ===
        1,
  );
  const lines = await page
    .locator(".books-year-line")
    .evaluateAll((each) =>
      each.map((line) => getComputedStyle(line).borderBottomWidth),
    );
  check(
    "a line of a statement has no line of its own",
    lines.length > 5 && lines.every((width) => width === "0px"),
    lines.slice(0, 4),
  );
  await capture("year");
  const next = page.getByRole("button", { name: /^Next date:/u });
  await next.click();
  const datesDialog = dialog("Next dates");
  await datesDialog.waitFor({ state: "visible" });
  const dateRows = await datesDialog.locator(".books-date-row").count();
  check("the next date opens each date", dateRows >= 1, dateRows);
  await capture("next-dates");
  await page.keyboard.press("Escape");
  await datesDialog.waitFor({ state: "hidden" });

  // 7. The Returns sheet.
  await sheet("Returns").click();
  const facts = page.getByRole("form", {
    name: "Facts of the year for the consumption tax return",
  });
  await facts.waitFor({ state: "visible" });
  const amounts = facts.locator("input.books-amount-input");
  check(
    "the facts ask one question, with no amount",
    (await amounts.count()) === 0 &&
      (await facts.getByRole("radio", { name: "No" }).isChecked()),
    await amounts.count(),
  );
  check(
    "the base period stays on the Returns sheet",
    (await page.getByLabel(/^Taxable sales of the base period/u).count()) === 1,
  );
  await capture("returns");
  await facts.getByText("Yes", { exact: true }).click();
  check(
    "a yes shows the six amounts",
    (await amounts.count()) === 6,
    await amounts.count(),
  );
  await amounts.first().fill("1200");
  await facts.getByRole("button", { name: "Save" }).click();
  await facts
    .getByText("The facts are saved. The return shows them.")
    .waitFor({ state: "visible" });
  await capture("returns-amounts");
  await facts.getByText("No", { exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        "form[aria-label^='Facts of the year'] input.books-amount-input",
      ).length === 0,
  );
  await sheet("Year").click();
  await sheet("Returns").click();
  await facts.waitFor({ state: "visible" });
  check(
    "a no saved each amount as zero",
    (await amounts.count()) === 0 &&
      (await facts.getByRole("radio", { name: "No" }).isChecked()),
  );
  const forms = page.getByRole("group", { name: "Forms of the return" });
  const shownForms = () =>
    page
      .locator(".books-returns > section.books-close-posts")
      .evaluateAll((each) =>
        each.map((form) => form.getAttribute("aria-label")),
      );
  const first = await shownForms();
  check("one form shows", first.length === 1, first);
  await forms.getByText("付表2-3", { exact: true }).click();
  await page
    .locator(
      ".books-returns > section.books-close-posts[aria-label^='付表2-3']",
    )
    .waitFor({ state: "visible" });
  const second = await shownForms();
  check(
    "the switch shows the chosen form alone",
    second.length === 1 && second[0].startsWith("付表2-3"),
    second,
  );
  return { result: "passed", checks, captures };
};
