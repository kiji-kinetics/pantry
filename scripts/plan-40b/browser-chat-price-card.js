async (page) => {
  const PREVIEW = "http://127.0.0.1:3191/chat-preview.html?scenario=commerce-action&conversation=conv_00000000-0000-0000-0000-000000000001";
  const checks = [];
  const check = (name, passed, detail) => {
    checks.push({ name, passed: Boolean(passed), detail });
    if (!passed) throw new Error(`${name}: ${JSON.stringify(detail ?? null)}`);
  };
  const calls = () => page.evaluate(() => [...(window.builtInCommercePreviewCalls ?? [])]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(PREVIEW);
  await page.locator("a[href$='/chat']").first().click();
  const card = page.getByRole("region", { name: "Change a menu price" });
  await card.waitFor({ timeout: 20_000 });
  const text = await card.innerText();
  check("the card shows the item, the price before and after", text.includes("Black sesame financier") && text.includes("¥300") && text.includes("¥280"), text);
  const button = card.getByRole("button", { name: "Approve and apply", exact: true });
  check("one button approves and applies", (await button.count()) === 1);
  const answer = await card.locator("xpath=ancestor::article[1]").innerText();
  check("the answer shows no link to another page", !answer.includes("commerceAction=") && !answer.includes("Approve the price change"), answer.slice(0, 400));
  check("the card offers Reject", (await card.getByRole("button", { name: "Reject", exact: true }).count()) === 1);
  await page.screenshot({ path: "output/playwright/plan-40b-price-card/01-proposed.png" });

  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = (url, name, features) => {
      window.pantryOpened = [...(window.pantryOpened ?? []), String(url)];
      const nonce = new URL(String(url), window.location.origin).searchParams.get("action") ?? "";
      return open(`/approval-signed-in.html?action=${encodeURIComponent(nonce)}`, name, features);
    };
  });
  const before = page.url();
  await button.click();
  const confirm = page.getByRole("dialog", { name: "Confirm that it is you" });
  await confirm.waitFor({ timeout: 15_000 });
  await page.screenshot({ path: "output/playwright/plan-40b-price-card/02-confirm.png" });
  check("nothing is approved before the sign-in", !(await calls()).includes("POST approval"));
  const popupEvent = page.waitForEvent("popup");
  await confirm.getByRole("button", { name: "Sign in with Google", exact: true }).click();
  const popup = await popupEvent;
  await card.locator(".action-state-confirmed").waitFor({ timeout: 15_000 });
  const opened = await page.evaluate(() => window.pantryOpened ?? []);
  const steps = await calls();
  check("the sign-in opened in a window, with the approval's purpose", opened.length === 1 && opened[0].includes("/v1/control/auth/google/start?purpose=approval"), opened);
  check("the chat page did not move", page.url() === before, page.url());
  check("the sign-in came first, then the approval, then the change", steps.indexOf("POST sign-in") >= 0 && steps.indexOf("POST sign-in") < steps.indexOf("POST approval") &&
    steps.indexOf("POST approval") < steps.indexOf("POST execute"), steps);
  await popup.waitForEvent("close", { timeout: 5_000 }).catch(() => undefined);
  check("the sign-in window closed itself", popup.isClosed());
  const offer = page.getByRole("dialog", { name: "Use a passkey next time" });
  await offer.waitFor({ timeout: 5_000 });
  await page.screenshot({ path: "output/playwright/plan-40b-price-card/03-offer.png" });
  await offer.getByRole("button", { name: "Not now", exact: true }).click();
  await offer.waitFor({ state: "hidden", timeout: 5_000 });
  check("no decision button stays after the change is live", (await card.getByRole("button").count()) === 0);
  await page.screenshot({ path: "output/playwright/plan-40b-price-card/04-applied.png" });
  return { result: "passed", checks, steps };
}
