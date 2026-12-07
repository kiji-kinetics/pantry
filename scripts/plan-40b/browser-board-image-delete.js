async (page) => {
  // Image delete in the board editor (Plan 40B), in a real browser against a
  // local Worker with its own D1 (the Plan 74 harness). In the Images panel,
  // a delete asks a second time and names the board that shows the image.
  // browser-board-gallery.js covers the delete and the restore of a board.
  //
  // Run: python3 scripts/plan-74/run-browser.py --journey scripts/plan-40b/browser-board-image-delete.js \
  //   --entry /menus-preview.html --artifacts output/playwright/plan-40b-image-delete
  //
  // The harness Worker has no shop, so this browser answers the shop's image
  // list and the image delete; pi-menu-board-archive.test.ts proves those
  // routes against Commerce.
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
  const boardUrl = `${PORTAL}/menus-preview.html?organisation=${fixtures.organisationId}&tab=boards`;
  const base = `/v1/control/organisations/${encodeURIComponent(fixtures.organisationId)}/commerce/media/content/`;
  const IMAGE = { mediaId: "media_" + "c".repeat(32), altText: "Window bake" };
  const deletes = [];
  await page.context().route("**/commerce/media", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, mediaBase: base, images: [{ ...IMAGE, url: `${base}${IMAGE.mediaId}` }] }) })
    : route.continue());
  await page.context().route("**/commerce/media/content/**", (route) => route.fulfill({
    status: 200,
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#c58b4e"/></svg>',
  }));
  await page.context().route("**/commerce/media/delete", async (route) => {
    deletes.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: "media_on_board", boards: ["Window"] }) });
  });

  const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
  if (!session.ok()) throw new Error("Session failed for Owner");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(boardUrl);
  const make = async (name) => {
    const start = page.locator(".menu-board-start");
    await start.waitFor({ timeout: 15_000 });
    await start.getByRole("button", { name: "Design a menu screen", exact: true }).click();
    await start.locator('input[value="canvas_landscape:blank"]').check();
    await start.getByLabel("Name", { exact: true }).fill(name);
    await start.getByRole("button", { name: "Create menu", exact: true }).click();
    await start.waitFor({ state: "detached", timeout: 15_000 });
    await page.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });
  };
  await make("Window");

  // An image delete asks a second time, and the refusal names the board.
  await page.getByRole("tab", { name: "Images", exact: true }).click();
  const panel = page.getByRole("region", { name: "Images" });
  await panel.getByRole("button", { name: "Delete Window bake from the shop", exact: true }).click();
  const confirm = panel.getByRole("group", { name: "Delete this image?" });
  await confirm.waitFor();
  check("nothing is deleted before the second click", deletes.length === 0, deletes);
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await panel.getByText("A menu shows this image: Window. Take it off the menu first.", { exact: true }).waitFor({ timeout: 15_000 });
  check("the delete sent the image", deletes.length === 1 && deletes[0]?.mediaId === IMAGE.mediaId, deletes);
  await capture("01-image-on-board");
  return { result: "passed", checks, captures, deletes };
}
