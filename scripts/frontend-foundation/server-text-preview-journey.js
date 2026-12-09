// The sentences that the server words (Plan 101), on the dev previews of the
// Portal: the name of a capability on the Access page (`CAPABILITY_TEXTS`), a
// failed chat turn (`CHAT_TEXTS`), a refused bake (`BAKE_TEXTS`) and the
// activity of a device (`DEVICE_TEXTS`). Each preview answers with the
// server's own English sentences. A person who chose 日本語 reads each
// sentence in Japanese; a person who chose English reads it as the server
// sent it. A preview takes the language of the device (the Access, Bakes and
// Devices previews) or of the account preference (the chat, with
// `?preferenceUser`). The screenshots are the evidence, in
// output/portal-japanese.
async function serverTextPreviewJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/portal-japanese";
  const userId = "user_00000000-0000-4000-8000-000000000001";
  const problems = [];
  const checks = [];
  const expect = (condition, message) => {
    if (condition) checks.push(message);
    else problems.push(message);
  };
  const shows = (scope, text) =>
    scope
      .getByText(text, { exact: true })
      .first()
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      );
  const hidden = async (scope, text) =>
    !(await scope
      .getByText(text, { exact: true })
      .first()
      .isVisible()
      .catch(() => false));
  const screenshot = (name) =>
    page.screenshot({
      path: `${artifacts}/desktop-ja-${name}.png`,
      animations: "disabled",
    });
  // A new document in the language of the device.
  const open = async (url, language) => {
    await page.goto(`${origin}${url}`);
    await page.evaluate((value) => {
      for (const key of Object.keys(localStorage))
        if (
          key.startsWith("pantry:preferences:") ||
          key === "pantry:portal-language"
        )
          localStorage.removeItem(key);
      if (value !== "en") localStorage.setItem("pantry:portal-language", value);
    }, language);
    await page.reload();
  };

  let preference = "ja";
  const languageRoute = "**/v1/control/user/preferences/language";
  await page.route(languageRoute, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            userId,
            area: "language",
            schemaVersion: 1,
            revision: 1,
            updatedAt: 1792717200000,
            values: { language: preference },
          }),
        })
      : route.fallback(),
  );

  try {
    await page.setViewportSize({ width: 1440, height: 1000 });

    // The name of a capability, as the approval card and Access show it.
    const capability = {
      ja: "販売の変更を提案する",
      en: "Propose governed commerce actions",
    };
    for (const language of ["ja", "en"]) {
      await open(
        "/access-preview.html?scenario=populated&view=capabilities",
        language,
      );
      expect(
        await shows(page, capability[language]),
        `Access in ${language} shows the capability: ${capability[language]}`,
      );
      if (language === "ja") {
        expect(
          await hidden(page, capability.en),
          "Access in Japanese does not show the English name of the capability.",
        );
        await page
          .getByText(capability.ja, { exact: true })
          .first()
          .scrollIntoViewIfNeeded();
        await screenshot("access-capability-name");
      }
    }

    // A failed chat turn, in the language of the account preference.
    const failure = {
      ja: "選択した AI はこの回答を完了できませんでした。接続と予算を確認してから、もう一度お試しください。",
      en: "The selected AI could not finish this response. Check its connection and budget, then retry.",
    };
    for (const language of ["ja", "en"]) {
      preference = language;
      await open(
        `/chat-preview.html?scenario=failed-stream&conversation=conv_00000000-0000-0000-0000-000000000001&preferenceUser=${userId}`,
        "en",
      );
      await page.locator('a[href$="/chat"]').first().click();
      expect(
        await shows(page, failure[language]),
        `The chat in ${language} shows the failed turn: ${failure[language]}`,
      );
      if (language === "ja") await screenshot("chat-failed-turn");
    }

    // A bake that Commerce refuses, because some pieces are sold.
    const product = "Brown butter financier";
    const bake = {
      ja: {
        list: "今日の焼成",
        baked: `${product}を48個焼成完了`,
        less: `${product}を1個減らす`,
        refusal: `販売システムが在庫の変更を拒否しました: この${product}の一部はすでに売れています。焼成の良品の数は48個のままです。`,
      },
      en: {
        list: "Bakes of today",
        baked: `Baked 48 ${product}`,
        less: `One less ${product}`,
        refusal: `Commerce refused the stock change: some of these ${product} pieces are sold. The bake keeps its count of 48.`,
      },
    };
    for (const language of ["ja", "en"]) {
      const words = bake[language];
      await open("/kitchen-preview.html?page=bakes&scenario=hand", language);
      const row = page
        .getByRole("list", { name: words.list, exact: true })
        .getByRole("listitem")
        .filter({ hasText: product });
      await row.getByRole("button", { name: words.baked, exact: true }).click();
      const less = row.getByRole("button", { name: words.less, exact: true });
      await less.waitFor();
      await page.evaluate(() => {
        window.bakePreview.mode = "sold";
      });
      await less.click();
      expect(
        await row
          .getByRole("alert")
          .filter({ hasText: words.refusal })
          .waitFor({ timeout: 15_000 })
          .then(
            () => true,
            () => false,
          ),
        `A refused bake in ${language} shows: ${words.refusal}`,
      );
      if (language === "ja") await screenshot("bakes-refusal");
    }

    // The activity of a device, in its drawer.
    const activity = {
      ja: [
        "担当者が確定しました。",
        "デバイスが故障 E07 を報告しています。デバイスのメッセージ：「The dial position does not match the command.」",
      ],
      en: [
        "Confirmed by a person.",
        'The device reports fault E07. It said: "The dial position does not match the command."',
      ],
    };
    for (const language of ["ja", "en"]) {
      await open("/devices-preview.html", language);
      await page.getByText("Hob dial servo", { exact: true }).first().click();
      const drawer = page.getByRole("dialog");
      for (const sentence of activity[language])
        expect(
          await shows(drawer, sentence),
          `The device drawer in ${language} shows: ${sentence}`,
        );
      if (language === "ja") {
        expect(
          await hidden(drawer, activity.en[0]),
          "The device drawer in Japanese does not show the English activity.",
        );
        await drawer
          .getByText(activity.ja[0], { exact: true })
          .scrollIntoViewIfNeeded();
        await screenshot("device-activity");
      }
    }
  } finally {
    await page.unroute(languageRoute);
    await page.evaluate(() => {
      localStorage.removeItem("pantry:portal-language");
    });
  }

  return {
    status: problems.length === 0 ? "passed" : "failed",
    checks,
    problems,
  };
}
