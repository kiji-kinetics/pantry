async (page) => {
  // The board gallery (Plan 40B), in a real browser against a local Worker
  // with its own D1 (the Plan 74 harness). The boards, their pictures, the
  // screen pairing, the delete (an archive) and the restore go through the
  // real Worker routes.
  //
  // The owner makes two boards and pairs a TV with one of them. The gallery
  // shows both boards with a picture and their screens. The board on the TV
  // has no delete. The owner deletes the other board, which needs a second
  // press, and restores it from "Deleted menus" on the same sheet. A press on
  // a board opens it in the editor. With the TV removed and every board
  // deleted, the start screen leads back to the gallery, which restores one.
  // The address opens the gallery after a reload.
  //
  // Run: python3 scripts/plan-74/run-browser.py --journey scripts/plan-40b/browser-board-gallery.js \
  //   --entry /menus-preview.html --artifacts output/playwright/plan-40b-gallery
  const WORKER = "http://127.0.0.1:8874";
  const PORTAL = "http://127.0.0.1:3174";
  const fixtures = JOURNEY_FIXTURES;
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const checks = [];
  const captures = [];
  const check = (name, passed, detail) => {
    checks.push({ name, passed: Boolean(passed), detail });
    if (!passed) throw new Error(`${name}: ${JSON.stringify(detail ?? null)}`);
  };
  const capture = async (name) => {
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png` });
    captures.push(`${name}.png`);
  };
  const until = async (name, read, test, timeout = 15_000) => {
    const deadline = Date.now() + timeout;
    let value;
    while (Date.now() < deadline) {
      value = await read();
      if (test(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    check(name, false, value);
    return value;
  };
  const boardUrl = `${PORTAL}/menus-preview.html?organisation=${fixtures.organisationId}`;
  // The harness Worker has no shop: the browser answers the image list.
  await page.context().route("**/commerce/media", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, mediaBase: null, images: [] }) })
    : route.continue());

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(boardUrl);
  const make = async (name, start) => {
    const sheet = page.locator(".menu-board-start");
    await sheet.waitFor({ timeout: 15_000 });
    await sheet.getByRole("button", { name: "Design a menu screen", exact: true }).click();
    await sheet.locator(`input[value="canvas_landscape:${start}"]`).check();
    await sheet.getByLabel("Name", { exact: true }).fill(name);
    await sheet.getByRole("button", { name: "Create menu", exact: true }).click();
    await sheet.waitFor({ state: "detached", timeout: 15_000 });
    await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });
  };
  await make("Counter", "poster");
  await page.getByRole("button", { name: "New menu", exact: true }).first().click();
  await make("Window", "blank");
  const chips = page.getByRole("group", { name: "Menus" }).getByRole("button");
  const titles = async () => (await chips.allTextContents()).map((text) => text.replace(/\d+ screens?$/u, "").trim());
  await until("both boards are in the board list", titles, (list) => list.includes("Window") && list.includes("Counter"));

  // A TV pairs with Window, through the Screens sheet and its real code.
  const pairing = await (await page.request.post(`${WORKER}/v1/screens/pairings`)).json();
  check("the TV got a pairing code", typeof pairing.code === "string", pairing);
  const pair = async () => {
    await page.getByRole("navigation", { name: "Menu views" }).getByRole("button", { name: "Screens", exact: true }).click();
    const screens = page.getByRole("region", { name: "Screens" });
    await screens.getByRole("button", { name: "Add a screen", exact: true }).click();
    const dialog = page.locator(".menu-screens-dialog");
    await dialog.getByLabel("Code from the screen").fill(pairing.code);
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: "Window", exact: true }).click();
    await dialog.getByRole("button", { name: "Pair screen", exact: true }).click();
    await screens.getByText("Counter TV", { exact: true }).waitFor({ timeout: 15_000 });
    return screens;
  };
  const screens = await pair();
  await page.keyboard.press("Escape");
  await screens.waitFor({ state: "detached", timeout: 15_000 });

  // 1. The gallery lists every board with a picture and its screens.
  await page.getByRole("button", { name: "All menus", exact: true }).click();
  const gallery = page.getByRole("region", { name: "Your designs", exact: true });
  await gallery.waitFor({ timeout: 15_000 });
  const active = gallery.getByRole("list", { name: "Menus", exact: true });
  const card = (list, name) => list.getByRole("listitem").filter({ has: page.locator(".menu-board-gallery-name strong", { hasText: name }) });
  // A card of a board; the QR order page is a card of the same list.
  const names = async (list) => (await list.locator("li[data-board]").locator(".menu-board-gallery-name strong").allTextContents()).sort();
  await until("the gallery lists both boards", () => names(active), (list) => list.join() === "Counter,Window");
  for (const name of ["Counter", "Window"])
    await card(active, name).locator('.menu-board-gallery-picture[data-state="ready"]').waitFor({ timeout: 15_000 });
  // The picture is the board's own draft: the template's heading names it.
  const counterPicture = await card(active, "Counter").locator(".menu-board-gallery-picture").evaluate((node) => node.textContent ?? "");
  check("the picture of Counter draws its draft", counterPicture.includes("Counter"), counterPicture.slice(0, 200));
  check("Window is on one screen", (await card(active, "Window").getByText("On 1 screen", { exact: true }).count()) === 1);
  check("Counter is on no screen", (await card(active, "Counter").getByText("Not on a screen", { exact: true }).count()) === 1);
  check("the board on a screen has no delete", await card(active, "Window").getByRole("button", { name: "Delete Window", exact: true }).isDisabled());
  await capture("01-gallery");

  // 2. A delete needs a second press. The board moves to Deleted menus.
  await card(active, "Counter").getByRole("button", { name: "Delete", exact: true }).click();
  const question = card(active, "Counter").getByRole("group", { name: "Delete Counter?" });
  await question.waitFor();
  check("nothing is deleted before the second press", (await names(active)).join() === "Counter,Window");
  await capture("02-delete-question");
  await question.getByRole("button", { name: "Delete", exact: true }).click();
  const deleted = gallery.getByRole("list", { name: "Deleted menus", exact: true });
  await until("Counter is in Deleted menus", () => names(deleted), (list) => list.join() === "Counter");
  await until("only Window stays in the boards", () => names(active), (list) => list.join() === "Window");
  await until("the board list under the sheet lost Counter", titles, (list) => list.join() === "Window");
  await card(deleted, "Counter").locator('.menu-board-gallery-picture[data-state="ready"]').waitFor({ timeout: 15_000 });
  await capture("03-deleted");

  // 3. A restore brings it back, and a press on its picture opens it.
  await card(deleted, "Counter").getByRole("button", { name: "Restore Counter", exact: true }).click();
  await until("Counter is back in the boards", () => names(active), (list) => list.join() === "Counter,Window");
  check("Deleted menus is gone", (await deleted.count()) === 0);
  await card(active, "Counter").getByRole("button", { name: "Open Counter", exact: true }).click();
  await gallery.waitFor({ state: "detached", timeout: 15_000 });
  await until("the editor shows Counter", () => chips.filter({ hasText: "Counter" }).getAttribute("aria-pressed"), (value) => value === "true");
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });
  await capture("04-opened");

  // 4. With the TV removed, Window can go. With every board deleted, the
  //    start screen leads to the gallery, and a restore still works.
  await page.getByRole("navigation", { name: "Menu views" }).getByRole("button", { name: "Screens", exact: true }).click();
  const row = page.getByRole("region", { name: "Screens" }).locator(".menu-screens-row");
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await row.waitFor({ state: "detached", timeout: 15_000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "All menus", exact: true }).click();
  await gallery.waitFor({ timeout: 15_000 });
  for (const name of ["Window", "Counter"]) {
    await card(active, name).getByRole("button", { name: "Delete", exact: true }).click();
    await card(active, name).getByRole("group", { name: `Delete ${name}?` }).getByRole("button", { name: "Delete", exact: true }).click();
    await until(`${name} is in Deleted menus`, () => names(deleted), (list) => list.includes(name));
  }
  await gallery.getByText("No menus", { exact: true }).waitFor({ timeout: 15_000 });
  await capture("05-all-deleted");
  await gallery.getByRole("button", { name: "Close", exact: true }).click();
  const start = page.locator(".menu-board-start-layer");
  await start.getByRole("button", { name: "2 deleted menus", exact: true }).click();
  await gallery.waitFor({ timeout: 15_000 });
  await card(deleted, "Window").getByRole("button", { name: "Restore Window", exact: true }).click();
  await until("Window is back", () => names(active), (list) => list.join() === "Window");

  // 5. The address names the gallery: a reload opens it again.
  await page.goto(`${boardUrl}&tab=all-menus`);
  await gallery.waitFor({ timeout: 15_000 });
  await until("the gallery after a reload", () => names(active), (list) => list.join() === "Window");
  check("Counter stays deleted after a reload", (await names(deleted)).join() === "Counter");
  await capture("06-reloaded");
  return { result: "passed", checks, captures };
}
