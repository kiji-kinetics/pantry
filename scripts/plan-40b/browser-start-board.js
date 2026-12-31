async (page) => {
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

  await page.context().route("**/commerce/media", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, mediaBase: null, images: [] }) })
    : route.continue());
  const styles = async () => (await start.locator('input[name="menu-board-start"]').evaluateAll((inputs) => inputs.map((input) => input.value)));
  const places = async () => (await start.locator('input[name="menu-board-place"]').evaluateAll((inputs) => inputs.map((input) => input.value)));
  const place = (value) => start.locator(`input[name="menu-board-place"][value="${value}"]`);
  const placeBar = start.locator(".menu-board-start-place");
  const openPlace = (action) => placeBar.getByRole("button", { name: action, exact: true }).click();
  const allPlaces = () => start.getByRole("button", { name: "All places", exact: true }).click();
  const address = () => start.locator(".order-page-setup-address input").inputValue();
  const ORDER_PAGE = "https://menu.kiji.sh/journey-shop/";
  const rulers = () => page.locator(".pantry-canvas-ruler").count();
  const tools = page.getByRole("switch", { name: "Design tools", exact: true });

  await start.waitFor({ timeout: 15_000 });
  check("a shop with no board has no Close button", (await start.getByRole("button", { name: "Close", exact: true }).count()) === 0);
  check("the start screen keeps the Menu items and Screens buttons",
    await start.getByRole("button", { name: "Menu items", exact: true }).isVisible() &&
      await start.getByRole("button", { name: "Screens", exact: true }).isVisible());
  check("the page has one Menu items button",
    (await page.getByRole("button", { name: "Menu items", exact: true }).count()) === 1);
  check("the shop floor has the four places in the order of a visit", (await places()).join() === "kiosk,tv,table,qr", await places());
  check("the menu screen is the first choice", await place("tv").isChecked());
  check("the start shows no style before the owner opens a place", (await styles()).length === 0, await styles());
  check("the menu screen draws the menu in three columns", (await start.locator('.shop-floor-place[data-place="tv"] .shop-screen-column').count()) === 3);
  check("the kiosk draws six tiles", (await start.locator('.shop-floor-place[data-place="kiosk"] .shop-screen-tile').count()) === 6);
  await until("the menu screen says that no screen plays a board", () => placeBar.locator(".menu-board-start-status").innerText(), "No screen yet");
  await capture("01-start");

  await place("kiosk").check();
  await until("the place bar names the order kiosk", () => placeBar.locator("h3").innerText(), "Order kiosk");
  await openPlace("Set up the order kiosk");
  await start.getByText("Your order page has no address yet.", { exact: false }).waitFor();
  check("the kiosk with no address offers Menu items", await start.getByRole("button", { name: "Choose menu items", exact: true }).isVisible());
  await capture("02-kiosk-no-address");

  await page.context().route("**/menu-boards/facts", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, facts: { observedAt: Date.now(), entries: [], orderUrl: ORDER_PAGE } }) })
    : route.continue());
  await page.reload();
  await start.waitFor({ timeout: 15_000 });
  await place("kiosk").check();
  await until("the kiosk opens the order page", () => placeBar.locator(".menu-board-start-status").innerText(), "Opens the order page");
  check("the kiosk links to the order page as a customer sees it",
    (await placeBar.getByRole("link", { name: "See it as a customer", exact: true }).getAttribute("href")) === `${ORDER_PAGE}?kiosk=1`);
  await openPlace("Set up the order kiosk");
  await until("the kiosk opens the order page in kiosk mode", address, `${ORDER_PAGE}?kiosk=1`);
  check("the kiosk step has three steps", (await start.locator(".order-page-setup ol li").count()) === 3);
  check("the kiosk step draws the QR code", await start.locator(".order-page-setup").getByRole("img", { name: "QR code for the order page", exact: true }).isVisible());
  check("the kiosk step draws the kiosk", (await start.locator('.shop-floor-single .shop-floor-place[data-place="kiosk"] .shop-screen-tile').count()) === 6);
  check("the kiosk step offers no download", (await start.getByRole("button", { name: "Download the code", exact: true }).count()) === 0);
  await capture("03-kiosk");
  await allPlaces();
  check("All places keeps the kiosk chosen", await place("kiosk").isChecked());
  await place("table").check();
  await openPlace("Set up the table tablets");
  await until("the table tablet opens the order page in kiosk mode", address, `${ORDER_PAGE}?kiosk=1`);
  check("the table step names the table tablet address", await start.getByText("Table tablet address", { exact: true }).isVisible());
  await allPlaces();
  await place("qr").check();
  await until("the QR order page is on", () => placeBar.locator(".menu-board-start-status").innerText(), "On");
  await openPlace("Show the QR code");
  await until("the QR order page shows the order page itself", address, ORDER_PAGE);
  check("the QR order page offers its code as a picture", await start.getByRole("button", { name: "Download the code", exact: true }).isVisible());
  await capture("04-qr");
  await allPlaces();

  await place("tv").check();
  await openPlace("Design a menu screen");
  check("the menu screen has the designed menus, the pickup styles and the blank canvas", (await styles()).join() ===
    "canvas_landscape:poster,canvas_landscape:catalogue,canvas_landscape:gallery,canvas_landscape:price_list,canvas_landscape:leaflet,canvas_landscape:night_market,pickup_board:template,canvas_landscape:blank", await styles());

  await start.locator('input[value="canvas_landscape:price_list"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Window");
  check("the Price list style is the choice", await start.locator('input[value="canvas_landscape:price_list"]').isChecked());
  const card = start.locator(".menu-board-start-card").filter({ has: page.locator('input[value="canvas_landscape:price_list"]') });
  await until("the style card draws the board with its name",
    async () => (await card.locator(".menu-board-start-picture").evaluate((node) => node.textContent ?? "")).includes("Window"), true);
  const pictured = await card.locator(".menu-board-start-picture .menu-board").evaluate((node) => getComputedStyle(node).backgroundColor);
  check("the style card has the Price list background", pictured === "rgb(243, 243, 242)", pictured);
  const device = start.locator(".shop-floor-single .shop-device-board");
  await until("the menu screen device draws the board with its name",
    async () => (await device.evaluate((node) => node.textContent ?? "")).includes("Window"), true);
  const shown = await device.locator(".menu-board").evaluate((node) => getComputedStyle(node).backgroundColor);
  check("the menu screen device has the Price list background", shown === "rgb(243, 243, 242)", shown);
  await capture("05-price-list");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.locator(".menu-canvas-hit").first().waitFor({ timeout: 15_000 });
  check("the board has the Price list background", (await background()) === "rgb(243, 243, 242)", await background());
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });

  check("the editor opens with no rulers", (await rulers()) === 0, await rulers());
  check("the editor opens with no layout select", (await page.getByRole("combobox", { name: "Layout", exact: true }).count()) === 0);
  await capture("06-simple-editor");
  await tools.click();
  await until("the design tools show the rulers", rulers, 2);
  await until("the board is a free canvas", layout, "canvas_landscape");
  const heading = page.locator(".menu-canvas-hit").first();
  await heading.click();
  const edge = await page.locator('.pantry-canvas-handle[data-handle="e"]').boundingBox();
  if (!edge) throw new Error("The heading has no resize handle.");
  const originalWidth = await heading.evaluate(node => node.offsetWidth);
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x - 28, edge.y + edge.height / 2, { steps: 6 });
  await page.mouse.up();
  const editedWidth = await heading.evaluate(node => node.offsetWidth);
  check("the heading became narrower", editedWidth < originalWidth, { originalWidth, editedWidth });
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });
  await page.reload();
  const home = page.getByRole("region", { name: "Your designs", exact: true });
  await home.getByRole("button", { name: "Open Window", exact: true }).click();
  await home.waitFor({ state: "detached", timeout: 15_000 });
  await page.locator(".menu-canvas-hit").first().waitFor({ timeout: 15_000 });
  await until("the design tools stay on after a reload", rulers, 2);
  await until("the new width survives a reload", () => heading.evaluate(node => node.offsetWidth), editedWidth);
  await capture("07-design-tools");
  await tools.click();
  await until("the design tools go off again", rulers, 0);

  const screens = page.getByRole("group", { name: "Show on", exact: true });
  check("the board shows on its own screen", (await screens.getByRole("button", { name: "TV", exact: true }).getAttribute("aria-pressed")) === "true");
  await screens.getByRole("button", { name: "Tablet", exact: true }).click();
  await page.getByText("This is how a tablet shows the menu. Choose TV to edit.", { exact: true }).waitFor({ timeout: 15_000 });
  await capture("08-as-tablet");
  await screens.getByRole("button", { name: "TV", exact: true }).click();

  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.waitFor();
  check("New menu offers the Close button", await start.getByRole("button", { name: "Close", exact: true }).isVisible());
  await openPlace("Design a menu screen");
  await start.locator('input[value="pickup_board:template"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Pickup");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("button", { name: /^Pickup/u, pressed: true }).waitFor({ timeout: 15_000 });
  await until("the pickup board has the pickup layout", layout, "pickup_board");
  await capture("09-pickup-board");

  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.waitFor();
  await openPlace("Design a menu screen");
  await start.locator('input[value="canvas_landscape:blank"]').check();
  await start.getByLabel("Name", { exact: true }).fill("Table");
  await start.getByRole("button", { name: "Create menu", exact: true }).click();
  await start.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("button", { name: /^Table/u, pressed: true }).waitFor({ timeout: 15_000 });
  await until("the blank board is a canvas", () => page.locator(".menu-canvas").count(), 1);
  await until("the blank canvas has no element", () => page.locator(".menu-canvas-hit").count(), 0);

  await page.getByRole("button", { name: "New menu", exact: true }).click();
  await start.getByRole("button", { name: "Close", exact: true }).click();
  await start.waitFor({ state: "detached" });
  const boards = await page.locator(".menu-boards-chips button").count();
  check("three boards, and no fourth", boards === 3, boards);
  await capture("10-blank");

  await page.getByRole("button", { name: "All menus", exact: true }).click();
  await home.waitFor({ timeout: 15_000 });
  const cards = home.getByRole("list", { name: "Menus", exact: true }).getByRole("listitem");
  await until("the home has the three boards and the QR order page", () => cards.count(), 4);
  check("the pickup board is a pickup screen", (await cards.filter({ hasText: "Pickup screen" }).count()) === 1);
  check("the shop with two kinds of board has the filter", await home.getByRole("group", { name: "Kinds of design", exact: true }).isVisible());
  await home.getByRole("button", { name: "Pickup screens", exact: true }).click();
  await until("the filter leaves the pickup board", () => cards.count(), 1);
  await home.getByRole("button", { name: "All", exact: true }).click();
  const tiles = home.getByRole("region", { name: "Start a new design", exact: true }).getByRole("button");
  check("the home has the four places", (await tiles.count()) === 4, await tiles.count());
  await capture("11-home");
  await tiles.filter({ hasText: "Order kiosk" }).click();
  await until("the kiosk tile opens the kiosk step", address, `${ORDER_PAGE}?kiosk=1`);
  await start.getByRole("button", { name: "Close", exact: true }).click();
  await home.getByRole("button", { name: "Open QR order page", exact: true }).click();
  await until("the QR order page card opens its step", address, ORDER_PAGE);
  await start.getByRole("button", { name: "Done", exact: true }).click();
  await home.getByRole("button", { name: "New design", exact: true }).click();
  await until("New design opens the shop floor", async () => (await places()).join(), "kiosk,tv,table,qr");
  await start.getByRole("button", { name: "Close", exact: true }).click();
  await home.waitFor({ timeout: 15_000 });
  return { result: "passed", checks, captures };
}
