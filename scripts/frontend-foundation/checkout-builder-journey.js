// The checkout builder of the Menu Designer (Plan 170 phase 3), on the café
// preview page of the Portal. Its preview is the real shop page in a frame.
async function checkoutBuilderJourney(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Checkout", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Preview"]');
  const pay = frame.getByText("Continue to payment");
  const accent = page.getByRole("button", { name: "#a23b2a" });
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  const live = page.getByRole("status").filter({ hasText: /^Live$/u });
  const choose = (name) =>
    page.getByRole("radio", { name, exact: true }).check({ force: true });
  await pay.waitFor();
  await live.waitFor();
  await frame.getByText("Sesame latte").waitFor();

  await accent.click();
  await choose("Round");
  await page.getByText("2 changes, not published").waitFor();
  await page.waitForTimeout(400);
  const preview = await pay.evaluate((button) => {
    const { backgroundColor, borderRadius } = getComputedStyle(button);
    return { backgroundColor, borderRadius };
  });

  // White text does not show on a pale colour, so it cannot go live.
  await page.getByLabel("Own colour", { exact: true }).fill("#ffe08a");
  await page.getByText("too light for white text").waitFor();
  const paleRefused = await publish.isDisabled();
  await accent.click();

  await choose("Thank-you page");
  await frame.getByText("Pickup code").waitFor();
  await choose("Phone");

  await publish.click();
  await live.waitFor();
  const published = (await accent.getAttribute("aria-pressed")) === "true";
  await frame.getByText("Sesame latte").waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const phoneFits = await page
    .locator(".menu-board-sheet-body")
    .evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth);
  await page.setViewportSize({ width: 1280, height: 720 });
  return { preview, paleRefused, published, phoneFits };
}
