async (page) => {
  const ORIGIN = "http://127.0.0.1:3198";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const SHOP = "organisation_00000000-0000-4000-8000-000000000001";
  const PAIRER = "user_00000000-0000-4000-8000-000000000002";
  const CODE = "K7M2QX";
  const SECRET = "s".repeat(43);
  const words = (en) => ({ en, ja: en });
  const level = {
    kind: "operation",
    id: `dec_${"1".padStart(32, "0")}`,
    operation: "bake_level.set",
    title: words("Set a counter stock level"),
    subject: { type: "bake_level", id: "item_brown_butter" },
    facts: [
      {
        label: words("Counter level"),
        before: words("48 pieces"),
        after: words("60 pieces"),
      },
    ],
    level: 2,
    spokenYes: "shop",
    heardBy: "shop",
    digest: "digest_1",
    caseId: null,
    createdAt: Date.now(),
    expiresAt: Date.now() + 30 * 60_000,
  };
  const session = (more) => ({
    ok: true,
    identity: { userId: PAIRER, email: "", displayName: "Oven wall" },
    sharedScreen: true,
    supportRole: null,
    memberships: [
      {
        kind: "active",
        organisationId: SHOP,
        userId: PAIRER,
        personId: "person_mei",
        role: "operator",
        createdAt: Date.now(),
        organisationHandle: "cafe",
        organisationLogo: null,
        workspaces: [
          {
            workspaceId: "workspace_1",
            workspaceHandle: "shop",
            name: "Shop",
            createdAt: Date.now(),
            logo: null,
          },
        ],
      },
    ],
    membershipAvailability: "complete",
    ...more,
  });

  const errors = [];
  const proved = [];
  const sent = [];
  const asked = new Set();
  const sockets = new Set();
  let signedIn = session({
    identity: { userId: PAIRER, email: "mei@x.example", displayName: "Mei" },
    sharedScreen: false,
  });
  let pairing = "waiting";
  let waiting = [];
  let elsewhere = 0;
  const check = (condition, message) => {
    if (!condition)
      throw new Error(`${message} [errors: ${errors.join(" | ")}]`);
    proved.push(message);
  };
  const appears = (locator) =>
    locator.waitFor().catch(async (error) => {
      const shown = await page.locator("body").innerText();
      throw new Error(
        `${error.message} [after: ${proved.at(-1)}] [errors: ${errors.join(" | ")}] [page: ${shown}] [asked: ${[...asked].join(", ")}]`,
      );
    });
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 1194, height: 834 });
  const shot = async (name) => {
    await page.evaluate(() => {
      document.documentElement.dataset.pantryTheme = "paper";
      document.documentElement.dataset.portalTheme = "light";
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png` });
  };

  await page.goto(`${ORIGIN}/home-preview.html`);
  await appears(page.getByRole("link", { name: "Kitchen mode" }));
  const shop = await page.evaluate(async () => {
    const at = "/v1/control/organisations/preview";
    const read = (path) =>
      fetch(`${at}/${path}`).then((response) => response.json());
    return {
      bakes: await read("bakes"),
      "commerce/inventory": await read("commerce/inventory"),
      "commerce/order-queue": await read("commerce/order-queue"),
      "bakes/sell-outs": await read("bakes/sell-outs"),
    };
  });

  const json = (route, body, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  const context = page.context();
  await context.addCookies([
    { name: "pantry_csrf", value: "journey", url: ORIGIN },
  ]);
  await context.routeWebSocket(/\/v1\/control\/.*\/socket$/u, (socket) => {
    if (!socket.url().endsWith("/decisions/socket")) return;
    sockets.add(socket);
    socket.onClose(() => sockets.delete(socket));
  });
  const signal = () => {
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: "decisions_changed" }));
  };
  const refused = { ok: false, error: "control_session_revoked" };
  await context.route(/\/v1\/control\//u, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/v1/control/".length);
    if (path === "session")
      return signedIn === null
        ? json(route, refused, 401)
        : json(route, signedIn);
    if (path === "shared-screen/pairings")
      return json(route, {
        pairingId: `kitchen_${"a".repeat(24)}`,
        code: CODE,
        secret: SECRET,
        expiresAt: Date.now() + 600_000,
      });
    if (/^shared-screen\/pairings\/[^/]+\/session$/u.test(path)) {
      sent.push(
        `collect ${request.headers().authorization === `Bearer ${SECRET}`}`,
      );
      if (pairing === "waiting")
        return json(route, { state: "waiting", expiresAt: Date.now() + 1 });
      signedIn = session({});
      return json(route, { state: "paired" });
    }
    const inShop = path.replace(`organisations/${SHOP}/`, "");
    asked.add(`${request.method()} ${inShop}`);
    if (signedIn === null) return json(route, refused, 401);
    if (inShop === "decisions")
      return json(route, { decisions: waiting, elsewhere });
    if (inShop in shop) return json(route, shop[inShop]);
    if (inShop === "voice/vocabulary")
      return json(route, { ok: true, words: [] });
    const answer = /^operation-decisions\/[^/]+\/(allow|refuse|undo)$/u.exec(
      inShop,
    );
    if (answer === null)
      return json(route, { ok: false, error: "shared_screen_refused" }, 403);
    sent.push(answer[1]);
    waiting = [];
    return json(
      route,
      answer[1] === "undo"
        ? { ok: true, said: words("The counter level is 48 pieces now.") }
        : {
            ok: true,
            said: words("The counter level is 60 pieces now."),
            undo: true,
          },
    );
  });

  await page.goto(`${ORIGIN}/kitchen`);
  const pairingPage = page.locator(".kitchen-screen");
  await appears(page.locator(".kitchen-screen-code"));
  const first = await pairingPage.innerText();
  check(
    first.includes(CODE) && first.includes("Settings \u203a Kitchen screens"),
    "a tablet with no pairing shows a code and says where to type it",
  );
  check(
    first.includes("Mei is signed in on this tablet now."),
    "the page says that the pairing signs the person out on this tablet",
  );
  await shot("11-pairing");
  await page.setViewportSize({ width: 320, height: 690 });
  check(
    await pairingPage.evaluate((node) => node.scrollWidth <= node.clientWidth),
    "the code fits at 320 px",
  );
  await shot("12-pairing-phone");
  await page.setViewportSize({ width: 1194, height: 834 });

  const wall = page.locator(".kitchen-mode");
  const button = (name) => wall.getByRole("button", { name, exact: true });
  const view = (name) =>
    appears(page.locator(`.kitchen-mode[data-view="${name}"]`));
  elsewhere = 2;
  pairing = "paired";
  await view("quiet");
  await appears(wall.locator(".pantry-glance-tile").nth(2));
  check(
    sent.length > 0 && sent.every((each) => each === "collect true"),
    "the tablet collects its session with its secret, with no reload",
  );
  const quiet = await wall.innerText();
  check(
    quiet.includes("Kitchen screen: Oven wall") && !quiet.includes("Signed in"),
    "the bar names the screen and no person",
  );
  check(
    (await wall.getByRole("button", { name: "Exit" }).count()) === 0,
    "a shared screen has no Exit button",
  );
  await page.keyboard.press("Escape");
  await view("quiet");
  check(
    (await wall.locator("a").count()) === 0 &&
      (await wall.locator(".pantry-glance-tile").count()) === 3,
    "the wall shows the queue, the counter and the stock, and no link",
  );
  check(
    quiet.includes("2 more decisions wait for a person on their own device."),
    "the wall counts the decisions that it does not show",
  );
  await shot("13-wall-quiet");

  elsewhere = 0;
  waiting = [level];
  signal();
  await view("decision");
  await shot("14-wall-decision");
  await button("Change it").click();
  await view("outcome");
  check(
    (await wall.innerText()).includes("Approved on this screen at"),
    "the outcome names the screen and no person",
  );
  await shot("15-wall-outcome");
  await button("Undo").click();
  await appears(wall.getByText("Taken back on this screen at"));
  check(
    sent.slice(-2).join("|") === "allow|undo",
    "a tap allows the change, and Undo takes it back",
  );
  const paths = [...asked].sort();
  check(
    !paths.some((path) =>
      /chat|sales|costs|members|books|graph|preferences/u.test(path),
    ),
    `the wall asks for no chat, no sales and no people (${paths.join(", ")})`,
  );

  signedIn = null;
  pairing = "waiting";
  signal();
  await appears(page.locator(".kitchen-screen-code"));
  check(
    (await wall.count()) === 0,
    "a removed screen goes back to a pairing code at once",
  );
  check(errors.length === 0, `no page error ${errors.join(" | ")}`);

  await page.goto(`${ORIGIN}/settings-preview.html`);
  const section = page.locator(
    "section.portal-band:has(h2:text-is('Kitchen screens'))",
  );
  const pair = section.getByRole("button", { name: "Pair" });
  const fill = async (code) => {
    await section.getByLabel("Code", { exact: true }).fill(code);
    await section.getByLabel("Name of the screen").fill("Oven wall");
  };
  await appears(section);
  check(
    await pair.isDisabled(),
    "Settings asks for a full code and a name before it pairs",
  );
  await fill("AAAAAA");
  await pair.click();
  await appears(section.getByText("No tablet shows that code now."));
  await fill(CODE.toLowerCase());
  await pair.click();
  await appears(section.getByRole("heading", { name: "Oven wall" }));
  check(
    (await section.innerText()).includes("Paired by Pta on"),
    "a wrong code shows its reason, and the right code adds the screen",
  );
  await section.scrollIntoViewIfNeeded();
  await shot("16-settings");
  await section.getByRole("button", { name: "Remove" }).click();
  await appears(
    section.getByText("The tablet or Mac then knows nothing of the shop."),
  );
  await section.getByRole("button", { name: "Remove" }).last().click();
  await section
    .getByRole("heading", { name: "Oven wall" })
    .waitFor({ state: "detached" });
  check(true, "Remove asks first, and then the screen leaves the list");
  return { result: "passed", proved, sent, paths };
};
