async (page) => {
  // "Design a menu", the start screen of a new board (Plan 40B), and the
  // simple editor, against a local Worker with its own D1 (the Plan 74
  // harness).
  //
  // A shop with no board opens on the start screen, with the Menu items and
  // Screens buttons and no Cancel. The owner says where people see the menu;
  // each use has its own styles, and each style card draws the board with the
  // name that the owner types. The Price list style makes a free canvas in
  // the Newsprint colours. The editor opens with no rulers and no layout select; the
  // Design tools switch brings them, and the choice stays after a reload. The
  // screen switch shows the board as a tablet shows it. The pickup use makes
  // a pickup board. A blank canvas has no element, and a Cancel leaves the
  // boards as they were.
  //
  // Run: python3 scripts/plan-74/run-browser.py --journey scripts/plan-40b/browser-start-board.js \
  //   --entry /menus-preview.html --artifacts output/playwright/plan-40b-start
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
  // The form value of a Portal Select. Base UI keeps it in a hidden input that
  // it renders after the Select's parts.
  function selectValue(trigger) {
    return trigger.evaluate(function hiddenSelectValue(button) {
      for (let node = button; node !== null; node = node.parentElement) {
        for (
          let next = node.nextElementSibling;
          next !== null;
          next = next.nextElementSibling
        ) {
          if (
            next instanceof HTMLInputElement &&
            next.getAttribute("aria-hidden") === "true"
          )
            return next.value;
        }
      }
      throw new Error("A Portal Select has no hidden input.");
    });
  }

  const start = page.locator(".menu-board-start");
  const layout = () => selectValue(page.getByRole("combobox", { name: "Layout", exact: true }));
  const until = async (name, read, expected, timeout = 15_000) => {
    const deadline = Date.now() + timeout;
    let value;
    while (Date.now() < deadline) {
      value = await read();
      if (value === expected) return value;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    check(name, false, { expected, got: value });
    return value;
  };
  const background = () => page.locator(".menu-board").first().evaluate((node) => getComputedStyle(node).backgroundColor);

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${PORTAL}/menus-preview.html?organisation=${fixtures.organisationId}&tab=boards`);

  // The harness Worker has no shop: the browser answers the image list.
  await page.context().route("**/commerce/media", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, mediaBase: null, images: [] }) })
    : route.continue());
  const styles = async () => (await start.locator('input[name="menu-board-start"]').evaluateAll((inputs) => inputs.map((input) => input.value)));
  const rulers = () => page.locator(".menu-canvas-ruler").count();
  const tools = page.getByRole("switch", { name: "Design tools", exact: true });

  // 1. No board yet: the start screen opens by itself.
  await start.waitFor({ timeout: 15_000 });
  check("a shop with no board has no Cancel", (await start.getByRole("button", { name: "Cancel", exact: true }).count()) === 0);
  check("the start screen keeps the Menu items and Screens buttons",
    await start.getByRole("button", { name: "Menu items", exact: true }).isVisible() &&
      await start.getByRole("button", { name: "Screens", exact: true }).isVisible());
  check("the page has one Menu items button",
    (await page.getByRole("button", { name: "Menu items", exact: true }).count()) === 1);
  check("the counter use has the five designed menus and the blank canvas", (await styles()).join() ===
    "canvas_landscape:poster,canvas_landscape:catalogue,canvas_landscape:gallery,canvas_landscape:price_list,canvas_landscape:leaflet,canvas_landscape:blank", await styles());
  await capture("01-start");

  // 2. The pickup use has its own styles; the counter use comes back.
  await start.locator('input[name="menu-board-use"][value="pickup"]').check();
  check("the pickup use has the pickup styles", (await styles()).join() ===
    "canvas_landscape:night_market,pickup_board:template,canvas_landscape:blank", await styles());
  await capture("02-pickup-styles");
  await start.locator('input[name="menu-board-use"][value="counter"]').check();

  // 3. The Price list style. Its card draws the board with the typed name.
  await start.locator('input[value="canvas_landscape:price_list"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Window");
  check("the Price list style is the choice", await start.locator('input[value="canvas_landscape:price_list"]').isChecked());
  const card = start.locator(".menu-board-start-card").filter({ has: page.locator('input[value="canvas_landscape:price_list"]') });
  await until("the style card draws the board with its name",
    async () => (await card.locator(".menu-board-start-picture").evaluate((node) => node.textContent ?? "")).includes("Window"), true);
  const pictured = await card.locator(".menu-board-start-picture .menu-board").evaluate((node) => getComputedStyle(node).backgroundColor);
  check("the style card has the Price list background", pictured === "rgb(243, 243, 242)", pictured);
  await capture("03-price-list");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.locator(".menu-canvas-hit").first().waitFor({ timeout: 15_000 });
  check("the board has the Price list background", (await background()) === "rgb(243, 243, 242)", await background());
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });

  // 4. The editor opens simple. The Design tools switch brings the rulers
  //    and the layout select, and the choice stays after a reload.
  check("the editor opens with no rulers", (await rulers()) === 0, await rulers());
  check("the editor opens with no layout select", (await page.getByRole("combobox", { name: "Layout", exact: true }).count()) === 0);
  await capture("04-simple-editor");
  await tools.click();
  await until("the design tools show the rulers", rulers, 2);
  await until("the board is a free canvas", layout, "canvas_landscape");
  await page.reload();
  await page.locator(".menu-canvas-hit").first().waitFor({ timeout: 15_000 });
  await until("the design tools stay on after a reload", rulers, 2);
  await capture("05-design-tools");
  await tools.click();
  await until("the design tools go off again", rulers, 0);

  // 5. The screen switch shows the board as a tablet shows it.
  const screens = page.getByRole("group", { name: "Show on", exact: true });
  check("the board shows on its own screen", (await screens.getByRole("button", { name: "TV", exact: true }).getAttribute("aria-pressed")) === "true");
  await screens.getByRole("button", { name: "Tablet", exact: true }).click();
  await page.getByText("This is how a tablet shows the menu. Choose TV to edit.", { exact: true }).waitFor({ timeout: 15_000 });
  await capture("06-as-tablet");
  await screens.getByRole("button", { name: "TV", exact: true }).click();

  // 6. New board: the pickup use and the plain pickup board.
  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.waitFor();
  check("New menu offers Cancel", await start.getByRole("button", { name: "Cancel", exact: true }).isVisible());
  await start.locator('input[name="menu-board-use"][value="pickup"]').check();
  await start.locator('input[value="pickup_board:template"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Pickup");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("button", { name: /^Pickup/u, pressed: true }).waitFor({ timeout: 15_000 });
  await until("the pickup board has the pickup layout", layout, "pickup_board");
  await capture("07-pickup-board");

  // 7. New board: a blank canvas.
  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.waitFor();
  await start.locator('input[value="canvas_landscape:blank"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Table");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("button", { name: /^Table/u, pressed: true }).waitFor({ timeout: 15_000 });
  await until("the blank board is a canvas", () => page.locator(".menu-canvas").count(), 1);
  await until("the blank canvas has no element", () => page.locator(".menu-canvas-hit").count(), 0);

  // 8. Cancel leaves the boards as they were.
  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.getByRole("button", { name: "Cancel", exact: true }).click();
  await start.waitFor({ state: "detached" });
  const boards = await page.locator(".menu-boards-chips button").count();
  check("three boards, and no fourth", boards === 3, boards);
  await capture("08-blank");
  return { result: "passed", checks, captures };
}
