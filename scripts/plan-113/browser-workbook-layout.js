async (page) => {
  // The layout of the Books workbook, in a real browser against a local
  // Worker with its own D1 and ledger engine. Run it with
  //   node scripts/plan-111/run-browser.mjs \
  //     --journey scripts/plan-113/browser-workbook-layout.js \
  //     --entry /books-preview.html --artifacts output/playwright/books-layout
  //
  // The fixture's company books (from April 2026) hold entries, a bill and
  // purchases, and no row that waits.
  // 1. The sheet tabs share the heading row with Add a receipt and New entry;
  //    the month switch and the search of the journal share the toolbar.
  // 2. A receipt that the person adds waits in the journal: its bar says what
  //    to check first, keeps Not for the shop and Confirm together at its
  //    end, and has no second way to the document; the clip of the memo
  //    opens it. Back to default shows only while a change is not saved.
  // 3. The receipt panel says the rule of the receipts that post by
  //    themselves in one line; the Settings sheet changes it, with no
  //    drawer, and the panel then says the new rule.
  // 4. The office rule is adopted on the Settings sheet in place; the
  //    Documents sheet then says it and shows it.
  // 5. The work of the month end is in the toolbar of the Close sheet only.
  // 6. The Year sheet has its close before the statements; the Returns sheet
  //    has the facts and the year-end entries before one form at a time.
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
    page.evaluate(() => document.querySelector("dialog[open]") === null);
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

  // 2. A receipt that waits, and its bar.
  await page.getByRole("button", { name: "Add a receipt" }).click();
  const panel = page.locator(".books-band-body");
  await panel.waitFor({ state: "visible" });
  const note = await panel.locator(".books-limit-note").innerText();
  check(
    "the panel says the rule in one line",
    /posts by itself under/u.test(note) && /Change in Settings/u.test(note),
    note,
  );
  check(
    "the panel has no choice of the rule",
    (await panel.getByText("Posts by itself", { exact: true }).count()) === 0,
  );
  await capture("receipt-panel");
  await panel.getByText("From the drawer", { exact: true }).click();
  // A 1×1 PNG: the receipt waits, because nothing reads it here.
  await panel.locator(".books-drop-input").setInputFiles({
    name: "receipt.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  const bar = page.locator(".books-waiting-bar").first();
  await bar.waitFor({ state: "visible", timeout: 20000 });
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
  check(
    "the bar has no second way to the document",
    (await bar.getByRole("button", { name: "Show the document" }).count()) ===
      0,
  );
  await capture("journal-waiting-row");
  await page.locator(".books-clip").first().click();
  await page.locator(".books-band-body").waitFor({ state: "visible" });
  check("the clip of the memo opens the document", true);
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

  // 3. The rule of the receipts, on the Settings sheet.
  await page.getByRole("button", { name: "Add a receipt" }).click();
  await panel.getByRole("button", { name: "Change in Settings" }).click();
  await page
    .getByRole("heading", { name: "Receipts" })
    .waitFor({ state: "visible" });
  check(
    "the link opens the Settings sheet",
    (await sheet("Settings").getAttribute("aria-pressed")) === "true",
  );
  await page.getByText("Never", { exact: true }).click();
  await page
    .getByRole("radio", { name: "Never" })
    .and(page.locator(":checked"))
    .waitFor({ state: "attached" });
  check("the settings open no drawer", await noDrawer());
  await sheet("Journal").click();
  await page.getByRole("button", { name: "Add a receipt" }).click();
  await panel.waitFor({ state: "visible" });
  await page
    .locator(".books-limit-note", { hasText: "never posts by itself" })
    .waitFor({ state: "visible" });
  check("the panel says the new rule", true);
  await page.getByRole("button", { name: "Close the document" }).click();

  // 4. The office rule, adopted in place.
  await sheet("Settings").click();
  await page.getByLabel("Business name").fill("Sheet acceptance");
  await page.getByLabel("Checks each photo (管理責任者)").fill("Owner");
  await page.getByLabel("Takes the photos (作業担当者)").fill("Other");
  await capture("settings");
  await page.getByRole("button", { name: "Adopt the rule" }).click();
  await page
    .locator(".books-settings-group", { hasText: "Office rule from" })
    .waitFor({ state: "visible" });
  check("the rule is adopted with no drawer", await noDrawer());
  await capture("settings-rule-adopted");
  await sheet("Documents").click();
  const ruleLine = page.locator("p.books-office-rule");
  await ruleLine.waitFor({ state: "visible" });
  check(
    "the Documents sheet says the rule",
    /Office rule from/u.test(await ruleLine.innerText()),
    await ruleLine.innerText(),
  );
  check(
    "the Documents sheet has no month switch",
    (await page.getByRole("combobox", { name: "Month" }).count()) === 0,
  );
  await ruleLine.getByRole("button", { name: "Show the rule" }).click();
  await page.locator(".books-band-body").waitFor({ state: "visible" });
  check("the rule shows as a document", true);
  await capture("documents-rule");

  // 5. The work of the month end.
  await sheet("Journal").click();
  check(
    "the journal has no month-end work",
    (await page.getByRole("button", { name: "Post the payouts" }).count()) ===
      0,
  );
  await sheet("Close").click();
  const payouts = await box(
    page.getByRole("button", { name: "Post the payouts" }),
  );
  const closeMonth = await box(page.getByRole("combobox", { name: "Month" }));
  check(
    "the Close sheet has the month-end work beside the month",
    Math.abs(middle(payouts) - middle(closeMonth)) < 12,
    { payouts, closeMonth },
  );
  await capture("close-toolbar");

  // 6. The Year and the Returns.
  await sheet("Year").click();
  const close = await box(
    page.getByRole("button", { name: "Close the year…" }),
  );
  const dates = await box(page.getByRole("heading", { name: "Next dates" }));
  const balance = await box(
    page.getByRole("heading", { name: "Balance sheet (貸借対照表)" }),
  );
  check(
    "the close and the dates come before the statements",
    close.y < dates.y && dates.y < balance.y,
    { close, dates, balance },
  );
  await capture("year");
  await sheet("Returns").click();
  const totals = await box(page.locator(".books-return-totals").first());
  const facts = await box(
    page.getByRole("form", {
      name: "Facts of the year for the consumption tax return",
    }),
  );
  const entries = await box(
    page.getByRole("region", {
      name: "Tax entries of the year end (決算整理)",
    }),
  );
  const forms = page.getByRole("group", { name: "Forms of the return" });
  const switcher = await box(forms);
  check(
    "the totals, the facts and the year-end entries come before the forms",
    totals.y < facts.y && facts.y < entries.y && entries.y < switcher.y,
    { totals, facts, entries, switcher },
  );
  const shownForms = () =>
    page
      .locator(".books-returns > section.books-close-posts")
      .evaluateAll((each) =>
        each.map((form) => form.getAttribute("aria-label")),
      );
  const first = await shownForms();
  check("one form shows", first.length === 1, first);
  await capture("returns");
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
  await capture("returns-form-switch");
  return { result: "passed", checks, captures };
};
