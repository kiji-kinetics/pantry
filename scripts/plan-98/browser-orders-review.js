async (page) => {
  const ORIGIN = "http://127.0.0.1:3199";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const proved = [];
  const errors = [];
  const check = (condition, label) => {
    if (!condition) throw new Error(`Failed: ${label}`);
    proved.push(label);
  };
  page.on("pageerror", (error) => errors.push(String(error)));
  const noSideScroll = async (label) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    check(overflow <= 0, `${label}: no side scroll (${overflow}px)`);
  };
  const shot = async (name) => {
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png`, fullPage: true });
  };
  const posts = () => page.evaluate(() => window.ordersReviewPreviewPosts);

  for (const [width, height, size] of [
    [1280, 900, "desktop"],
    [390, 844, "390"],
  ]) {
    await page.setViewportSize({ width, height });

    await page.goto(`${ORIGIN}/orders-review-preview.html?view=review`);
    await page.getByRole("button", { name: "Needs review" }).click();
    await page.getByText("Paid after the checkout ended").waitFor();
    const text = await page.evaluate(() => document.body.innerText);
    check(
      text.includes("Provider payment pay_8f2c1d9e0a") &&
        text.includes("Refund with no answer for a day") &&
        text.includes("Buyer disputes a payment"),
      `${size}: the review list shows the late voucher, the refund with no answer and the dispute`,
    );
    await noSideScroll(`${size} review list`);
    await shot(`orders-review-${size}`);

    await page.getByRole("button", { name: "Resolve" }).first().click();
    const dialog = page.getByRole("dialog", {
      name: "Resolve a payment with no order",
    });
    await dialog.waitFor();
    await dialog.getByLabel("Note (optional)").fill("Refunded in KOMOJU");
    await noSideScroll(`${size} resolution dialog`);
    await shot(`orders-review-resolve-${size}`);
    await dialog.getByRole("button", { name: "Send for approval" }).click();
    await page.getByText("Sent for approval.").waitFor();
    const sent = (await posts()).at(-1);
    check(
      sent.kind === "resolve_unplaced_capture" &&
        sent.resolution === "refunded" &&
        sent.expectedRevision === 1,
      `${size}: the resolution names the capture, its revision and the outcome`,
    );

    await page.getByRole("button", { name: "Resolve" }).nth(1).click();
    const refund = page.getByRole("dialog", {
      name: "Record a refund with no answer",
    });
    await refund.waitFor();
    check(
      (await refund.getByText("What staff did").count()) === 0,
      `${size}: a refund with no answer has no choice of outcome`,
    );
    await noSideScroll(`${size} refund dialog`);
    await shot(`orders-review-refund-${size}`);
    await refund.getByRole("button", { name: "Send for approval" }).click();
    await refund.waitFor({ state: "hidden" });
    const ended = (await posts()).at(-1);
    check(
      ended.paymentAttemptId === "refund_preview_unanswered" &&
        ended.resolution === "refunded",
      `${size}: the record names the refund and its outcome`,
    );

    await page.goto(
      `${ORIGIN}/orders-review-preview.html?view=review&role=operator`,
    );
    await page.getByRole("button", { name: "Needs review" }).click();
    await page.getByText("Paid after the checkout ended").waitFor();
    check(
      (await page.getByRole("button", { name: "Resolve" }).count()) === 0,
      `${size}: an operator has no Resolve`,
    );
    await shot(`orders-review-operator-${size}`);

    await page.goto(`${ORIGIN}/orders-review-preview.html?view=order`);
    await page.getByText("Paid with").waitFor();
    const order = await page.evaluate(() => document.body.innerText);
    check(
      order.includes("Konbini") && order.includes("ref_7d1e2b"),
      `${size}: the order shows the method and the KOMOJU refund`,
    );
    await noSideScroll(`${size} order payment`);
    await shot(`order-payment-${size}`);
    await page
      .getByRole("button", { name: "Record a refund made in KOMOJU" })
      .click();
    const record = page.getByRole("dialog", {
      name: "Record a refund made in KOMOJU",
    });
    await record.waitFor();
    await record.getByLabel(/Amount refunded/u).fill("600");
    await record.getByLabel("KOMOJU refund ID").fill("ref_9a3f11");
    await noSideScroll(`${size} record dialog`);
    await shot(`order-payment-record-${size}`);
    await record.getByRole("button", { name: "Send for approval" }).click();
    await page.getByText("Sent for approval.").waitFor();
    const recorded = (await posts()).at(-1);
    check(
      recorded.kind === "record_provider_refund" &&
        recorded.amountMinor === 600 &&
        recorded.providerRefundReference === "ref_9a3f11" &&
        recorded.expectedOrderRevision === 3,
      `${size}: the record names the amount, the KOMOJU id and the order revision`,
    );
  }

  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved };
};
