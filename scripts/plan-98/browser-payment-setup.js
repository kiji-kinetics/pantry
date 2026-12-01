async (page) => {
  // The payment setup of Plan 98 Slice 3 in a browser: the KOMOJU card of the
  // Integrations page (empty form, then connected with its webhook URL) and
  // the payment routes of the Checkout page's editor with the review panel,
  // at 390 px and at desktop width. The preview pages answer the control
  // routes with the shapes of the Pantry Worker; the E2E journeys
  // komoju-account-setup, checkout-payment-routes and pi-payment-routes
  // prove the server side.
  const ORIGIN = "http://127.0.0.1:3198";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const SECRET = "sk_test_browser_secret_0042";
  const WEBHOOK_SECRET = "whsec_browser_secret_0042";
  const proved = [];
  const errors = [];
  const check = (condition, label) => {
    if (!condition) throw new Error(`Failed: ${label}`);
    proved.push(label);
  };
  page.on("pageerror", (error) => errors.push(String(error)));
  await page
    .context()
    .addCookies([{ name: "pantry_csrf", value: "csrf_preview", url: ORIGIN }]);
  const noSideScroll = async (label) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    check(overflow <= 0, `${label}: no side scroll (${overflow}px)`);
  };
  // A sheet fades in; the picture waits until it is still.
  const shot = async (name) => {
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png`, fullPage: true });
  };

  for (const [width, height, size] of [
    [1280, 900, "desktop"],
    [390, 844, "390"],
  ]) {
    await page.setViewportSize({ width, height });

    // 1. The KOMOJU card with no account: the form and the key warning.
    await page.goto(
      `${ORIGIN}/integrations-preview.html?integration=komoju&commerce=ready&scenario=empty`,
    );
    const connect = page.getByRole("button", { name: "Connect KOMOJU" });
    await connect.waitFor();
    check(
      (await page.getByText("KOMOJU has no restricted key.").count()) > 0,
      `${size}: the card says that the key has full access`,
    );
    await noSideScroll(`${size} KOMOJU form`);
    await shot(`komoju-empty-${size}`);
    await connect.scrollIntoViewIfNeeded();
    await shot(`komoju-empty-${size}-end`);

    // 2. An admin enters the keys and saves; the card shows the webhook URL
    //    and keeps no secret on the page.
    await page.getByLabel("Publishable key").fill("pk_test_browser_shop");
    await page.getByLabel("Secret key").fill(SECRET);
    await page.getByLabel("Webhook secret").fill(WEBHOOK_SECRET);
    await page.getByRole("checkbox", { name: "Bank transfer" }).uncheck();
    await page.getByRole("spinbutton", { name: /Days to pay/u }).fill("5");
    await connect.click();
    await page.getByText("Webhook URL", { exact: true }).waitFor();
    const text = await page.evaluate(() => document.body.innerText);
    check(
      text.includes("/v1/providers/komoju/webhooks/"),
      `${size}: the card shows the webhook URL`,
    );
    check(
      text.includes("Konbini, Pay-easy, PayPay") && text.includes("5 days"),
      `${size}: the card shows the methods and the days`,
    );
    const html = await page.content();
    check(
      !html.includes(SECRET) && !html.includes(WEBHOOK_SECRET),
      `${size}: no secret stays in the page`,
    );
    await page.getByRole("button", { name: "Replace keys" }).waitFor();
    await noSideScroll(`${size} KOMOJU connected`);
    await shot(`komoju-connected-${size}`);
    await page
      .getByRole("button", { name: "Replace keys" })
      .scrollIntoViewIfNeeded();
    await shot(`komoju-connected-${size}-end`);

    // 3. "Replace keys" opens the same form, with empty key fields.
    await page.getByRole("button", { name: "Replace keys" }).click();
    await page.getByRole("button", { name: "Save new keys" }).waitFor();
    check(
      (await page.getByLabel("Secret key").inputValue()) === "",
      `${size}: Replace keys starts with an empty secret`,
    );
    await shot(`komoju-replace-${size}`);

    // 4. The Checkout page's editor: a route for each method, and a card
    //    route to a Stripe account that takes no payment now is flagged.
    await page.goto(
      `${ORIGIN}/commerce-preview.html?page=checkout&scenario=fresh&stripeAccount=restricted`,
    );
    await page.getByRole("button", { name: "Edit settings" }).click();
    const routes = page.getByRole("list", { name: "Payment methods" });
    await routes.waitFor();
    check(
      (await routes.getByRole("checkbox", { name: "Konbini" }).isChecked()) &&
        (await routes.getByRole("checkbox", { name: "Card" }).isChecked()),
      `${size}: the draft routes a card and konbini`,
    );
    check(
      (await routes.getByText("Not taking payments now").count()) === 1,
      `${size}: the card route to a restricted Stripe account is flagged`,
    );
    // The admin turns PayPay on; it goes to KOMOJU, the only account that
    // takes it.
    await routes.getByRole("checkbox", { name: "PayPay" }).check();
    check(
      (
        await routes
          .getByRole("combobox", { name: "Payment account for PayPay" })
          .innerText()
      ).includes("KOMOJU"),
      `${size}: PayPay goes to KOMOJU`,
    );
    await routes.scrollIntoViewIfNeeded();
    await noSideScroll(`${size} routes editor`);
    await shot(`checkout-routes-editor-${size}`);

    // 5. The review panel of the saved draft shows its routes and the flag.
    await page.goto(
      `${ORIGIN}/commerce-preview.html?page=checkout&scenario=fresh&stripeAccount=restricted`,
    );
    await page.getByRole("button", { name: "Review publication" }).click();
    const review = page.getByRole("region", { name: "Publish this profile?" });
    await review.waitFor();
    const reviewText = await review.innerText();
    check(
      reviewText.includes("Konbini") && reviewText.includes("KOMOJU (test)"),
      `${size}: the review shows konbini to KOMOJU`,
    );
    check(
      reviewText.includes("Not taking payments now"),
      `${size}: the review flags the account that takes no payment`,
    );
    await review.scrollIntoViewIfNeeded();
    await noSideScroll(`${size} review panel`);
    await shot(`checkout-routes-review-${size}`);
  }

  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved };
};
