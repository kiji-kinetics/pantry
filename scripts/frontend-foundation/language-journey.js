// The language of the Portal (Plan 101), on the demo at /demo. A person opens
// the account menu and chooses 日本語: the shell, Today and Workspace settings
// turn Japanese, and the page search finds a page by its name in either
// language. The demo's example shop has one language, so each choice loads the
// tab again and the shop starts in the new language. A reload keeps Japanese. The shell fits a phone and 320 px in
// Japanese. English in the same menu turns the Portal back. It opens its own
// tab, so no other journey's storage or clock reaches it. The screenshots are
// the evidence, in output/portal-japanese.
async function languageJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/portal-japanese";
  const context = await page.context().browser().newContext();
  const tab = await context.newPage();
  const problems = [];
  const checks = [];
  const expect = (condition, message) => {
    if (condition) checks.push(message);
    else problems.push(message);
  };
  const visible = (selector) =>
    tab.locator(selector).locator("visible=true").first();
  const heading = (name) =>
    tab
      .getByRole("heading", { level: 1, name, exact: true })
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
  const shows = (text) =>
    tab
      .getByText(text)
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
  const navLink = (name) =>
    tab
      .getByRole("navigation")
      .getByRole("link", { name, exact: true })
      .first();
  const state = () =>
    tab.evaluate(() => ({
      lang: document.documentElement.lang,
      hint: localStorage.getItem("pantry:portal-language"),
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      title: document.title,
    }));
  const shot = (name) =>
    tab.screenshot({
      path: `${artifacts}/${name}.png`,
      animations: "disabled",
    });
  const openAccountMenu = async () => {
    await visible(".identity-menu > summary").click();
    await visible(".identity-menu[open] .identity-menu-language").waitFor();
  };
  const closeMenu = async () => {
    await tab.keyboard.press("Escape");
    await tab.waitForTimeout(200);
  };

  await tab.setViewportSize({ width: 1440, height: 1000 });
  await tab.goto(`${origin}/demo`);
  expect(await heading("Today"), "The demo opens Today in English.");
  expect(
    (await state()).lang === "en",
    "The document language is English at the start.",
  );
  await shot("desktop-en-today");

  // The choice: each language by its own name, in its own script.
  await openAccountMenu();
  const names = await tab
    .locator(".identity-menu[open] .pantry-segmented-option")
    .evaluateAll((labels) =>
      labels.map((label) => `${label.lang}:${label.textContent}`),
    );
  expect(
    names.join(" ") === "en:English ja:日本語",
    `The account menu offers English and 日本語 with their own lang: ${names.join(" ")}`,
  );
  // The demo's shop has one language, so a new language loads the tab again.
  const japaneseLoad = tab.waitForEvent("load");
  await tab.getByRole("radio", { name: "日本語", exact: true }).check();
  await japaneseLoad;
  expect(await heading("今日"), "Today is 今日 after 日本語.");
  await openAccountMenu();
  expect(
    await visible(".identity-menu[open]")
      .getByText("ログアウト", { exact: true })
      .isVisible(),
    "The account menu says ログアウト.",
  );
  await shot("desktop-ja-account-menu");
  await closeMenu();

  const japanese = await state();
  expect(japanese.lang === "ja", "The document language is ja.");
  expect(japanese.hint === "ja", "The device keeps ja as its hint.");
  expect(
    japanese.title.startsWith("今日 · "),
    `The tab title is Japanese: ${japanese.title}`,
  );
  for (const name of ["注文", "レジ", "焼成", "材料", "設定"])
    expect(await navLink(name).isVisible(), `The sidebar has ${name}.`);
  expect(
    await tab.getByRole("link", { name: "質問する" }).first().isVisible(),
    "The top bar says 質問する.",
  );
  await shot("desktop-ja-today");

  // The page search: a page name in either language finds the page.
  await tab.keyboard.press("Control+k");
  const search = tab.getByRole("combobox", {
    name: "ワークスペースのページを検索",
  });
  await search.waitFor();
  await search.fill("orders");
  expect(
    await tab.getByRole("option", { name: "注文", exact: true }).isVisible(),
    "The search finds 注文 by the English name.",
  );
  await search.fill("仕入");
  expect(
    await tab.getByRole("option", { name: "仕入れ", exact: true }).isVisible(),
    "The search finds 仕入れ by its Japanese name.",
  );
  await shot("desktop-ja-search");
  await tab.keyboard.press("Enter");
  expect(
    await tab
      .getByRole("link", { name: "仕入れ", exact: true })
      .first()
      .getAttribute("aria-current")
      .then((value) => value === "page"),
    "Enter opens 仕入れ as the current tab of 材料.",
  );

  // Workspace settings, from the sidebar.
  await navLink("設定").click();
  await tab
    .getByRole("link", { name: "ワークスペース設定", exact: true })
    .first()
    .click();
  await tab.waitForTimeout(1_500);
  expect(await heading("設定"), "The Settings entry is 設定.");
  await shot("desktop-ja-settings");

  // A reload keeps the choice: the account preference and the device hint.
  await tab.reload();
  expect(await heading("設定"), "After a reload the page is still Japanese.");
  expect((await state()).lang === "ja", "After a reload the document is ja.");
  await navLink("今日").click();
  expect(await heading("今日"), "Today opens as 今日 after the reload.");

  // A phone: the drawer and the page fit.
  await tab.setViewportSize({ width: 390, height: 844 });
  await tab.waitForTimeout(600);
  expect(
    (await state()).overflow <= 0,
    "Today in Japanese has no sideways scroll at 390 px.",
  );
  await shot("phone-ja-today");
  await tab.getByRole("button", { name: "サイドバーを開く" }).first().click();
  await tab.waitForTimeout(500);
  expect(await navLink("注文").isVisible(), "The phone drawer has 注文.");
  await shot("phone-ja-drawer");
  // A page link closes the drawer, as on a phone.
  await navLink("今日").click();
  await tab.waitForTimeout(600);
  expect(
    !(await navLink("注文").isVisible()),
    "A page link closes the phone drawer.",
  );

  // 320 px: the page and the account menu fit.
  await tab.setViewportSize({ width: 320, height: 720 });
  await tab.waitForTimeout(600);
  expect(
    (await state()).overflow <= 0,
    "Today in Japanese has no sideways scroll at 320 px.",
  );
  await shot("320-ja-today");
  // On a phone the account menu stands at the foot of the drawer.
  await tab.getByRole("button", { name: "サイドバーを開く" }).first().click();
  await tab.waitForTimeout(500);
  await openAccountMenu();
  const menu = await visible(".identity-menu[open] > div").boundingBox();
  expect(
    menu !== null && menu.x >= 0 && menu.x + menu.width <= 320,
    `The account menu fits 320 px: ${JSON.stringify(menu)}`,
  );
  await shot("320-ja-account-menu");

  // English again, from the same menu. The demo loads the tab again.
  const englishLoad = tab.waitForEvent("load");
  await tab
    .getByRole("radio", { name: "English", exact: true })
    .locator("visible=true")
    .first()
    .check();
  await englishLoad;
  await tab.getByRole("button", { name: "Expand sidebar" }).first().click();
  await tab.waitForTimeout(500);
  expect(await navLink("Orders").isVisible(), "The drawer is English again.");
  await navLink("Today").click();
  await tab.waitForTimeout(600);
  expect(await heading("Today"), "English turns Today back.");
  const english = await state();
  expect(english.lang === "en", "The document language is en again.");
  expect(english.hint === null, "The device hint is gone for English.");
  expect(
    english.overflow <= 0,
    "Today in English has no sideways scroll at 320 px.",
  );
  await shot("320-en-today");
  await tab.setViewportSize({ width: 1440, height: 1000 });
  await tab.waitForTimeout(400);
  expect(await navLink("Orders").isVisible(), "The sidebar is English again.");
  await shot("desktop-en-after");

  await context.close();
  return {
    status: problems.length === 0 ? "passed" : "failed",
    problems,
    checks,
    artifacts,
  };
}
