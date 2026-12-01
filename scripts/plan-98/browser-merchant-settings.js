async (page) => {
  // The Webhooks page and the site lists of the Checkout page (Plan 98 Slice
  // 4) in a browser, at desktop width and at 390 px: the one-time display of a
  // secret, add, restart, a new secret and delete, a site list with a wrong
  // origin and a stale answer, and the keyboard alone. The preview pages
  // answer the control routes as the Pantry Worker does; the E2E journeys
  // merchant-webhooks, storefront-site-origins and pi-webhooks prove the
  // server side.
  const ORIGIN = "http://127.0.0.1:3199";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const ADDRESS = "https://hooks.shop.example/purin";
  const proved = [];
  const errors = [];
  const consoleLines = [];
  const check = (condition, label) => {
    if (!condition) throw new Error(`Failed: ${label}`);
    proved.push(label);
  };
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (line) => consoleLines.push(line.text()));
  const context = page.context();
  await context.addCookies([
    { name: "pantry_csrf", value: "csrf_preview", url: ORIGIN },
  ]);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: ORIGIN,
  });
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
  const drawer = page.locator("dialog.side-drawer[open]");
  const button = (name) => drawer.getByRole("button", { name, exact: true });
  const secretOnPage = () =>
    drawer.locator('code[aria-label="Webhook secret"]');
  /** Where the browser keeps the secret outside the open drawer: nowhere. */
  const keptSomewhere = async (secret) => {
    const inPage = await page.evaluate(async (text) => {
      const places = [];
      const holds = (value) => String(value).includes(text);
      if (holds(JSON.stringify({ ...localStorage })))
        places.push("localStorage");
      if (holds(JSON.stringify({ ...sessionStorage })))
        places.push("sessionStorage");
      if (holds(window.location.href)) places.push("address");
      if (holds(JSON.stringify(window.history.state))) places.push("history");
      if (holds(document.cookie)) places.push("cookie");
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open(name);
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        for (const store of db.objectStoreNames) {
          const rows = await new Promise((resolve, reject) => {
            const all = db.transaction(store).objectStore(store).getAll();
            all.onsuccess = () => resolve(all.result);
            all.onerror = () => reject(all.error);
          });
          if (holds(JSON.stringify(rows))) places.push(`indexedDB ${name}`);
        }
        db.close();
      }
      for (const name of await caches.keys())
        for (const request of await (await caches.open(name)).keys())
          if (
            holds(await (await (await caches.open(name)).match(request)).text())
          )
            places.push(`cache ${name}`);
      return places;
    }, secret);
    if (consoleLines.some((line) => line.includes(secret)))
      inPage.push("console");
    return inPage;
  };
  const inDom = async (secret) => (await page.content()).includes(secret);
  const open = async (path) => {
    await page.goto(`${ORIGIN}/${path}`);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`${ORIGIN}/${path}`);
  };
  const secrets = new Set();
  // A wait that fails says after which check it failed.
  const fail = async (error) => {
    await page.screenshot({
      path: `${ARTIFACTS}/merchant-settings-failed.png`,
    });
    throw new Error(`${String(error)} after: ${proved.at(-1)}`);
  };

  const journey = async () => {
    for (const [width, height, size] of [
      [1280, 900, "desktop"],
      [390, 844, "390"],
    ]) {
      await page.setViewportSize({ width, height });

      // 1. A viewer sees no list; an empty shop offers the first webhook.
      await open("settings-preview.html?page=webhooks&scenario=viewer");
      await page.getByText("Webhooks are for owners and admins").waitFor();
      check(
        (await page.getByRole("button", { name: "Add webhook" }).count()) === 0,
        `${size}: a viewer gets no list and no button`,
      );
      await open("settings-preview.html?page=webhooks&scenario=empty");
      await page.getByText("No webhooks").waitFor();
      await shot(`webhooks-empty-${size}`);

      // 2. The list shows the address, the events, the state and the posts that
      //    wait or failed.
      await open("settings-preview.html?page=webhooks");
      const list = page.getByRole("list", { name: "Webhooks" });
      await list.waitFor();
      const listText = await list.innerText();
      check(
        listText.includes("https://stock.shop.example/hooks/purin") &&
          listText.includes("Stock, Products · 2 waiting") &&
          listText.includes("Every event · 12 failed") &&
          listText.includes("Failing"),
        `${size}: the list shows the address, events, state and posts`,
      );
      await noSideScroll(`${size} list`);
      await shot(`webhooks-list-${size}`);

      // 3. A wrong address and a refused address stay in the form.
      await page.getByRole("button", { name: "Add webhook" }).click();
      await drawer.getByLabel("Address").fill("http://hooks.shop.example");
      await button("Add webhook").click();
      await drawer.getByText("Give the full https address").waitFor();
      await drawer.getByLabel("Address").fill("https://10.0.0.5/purin");
      await button("Add webhook").click();
      await drawer.getByText("The shop cannot post to this address").waitFor();
      check(
        await drawer.getByRole("alert").evaluate((alert) => {
          const box = alert.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= window.innerHeight;
        }),
        `${size}: a wrong and a refused address say why, in view`,
      );
      await noSideScroll(`${size} add form`);
      await shot(`webhooks-add-${size}`);

      // 4. The add shows the secret one time, with the statement that Pantry
      //    cannot show it again. Copy puts that secret on the clipboard.
      await drawer.getByLabel("Address").fill(ADDRESS);
      await button("Add webhook").click();
      await secretOnPage().waitFor();
      const first = await secretOnPage().innerText();
      secrets.add(first);
      check(first.length > 30, `${size}: the add shows a secret`);
      check(
        (await drawer.innerText()).includes(
          "Purin Pantry cannot show it again",
        ),
        `${size}: the drawer says that Pantry cannot show it again`,
      );
      await button("Copy").click();
      await button("Copied").waitFor();
      check(
        (await page.evaluate(() => navigator.clipboard.readText())) === first,
        `${size}: Copy copies the secret`,
      );
      const kept = await keptSomewhere(first);
      check(
        kept.length === 0,
        `${size}: the open drawer is the only place (${kept.join(", ")})`,
      );
      await noSideScroll(`${size} secret`);
      await shot(`webhooks-secret-${size}`);

      // 5. After Done the secret is gone from the page, and a second look shows
      //    none.
      await button("Done").click();
      await drawer.waitFor({ state: "detached" });
      check(!(await inDom(first)), `${size}: the secret is gone after Done`);
      await page.getByRole("button", { name: ADDRESS }).click();
      check(
        (await button("Show the secret").count()) === 0,
        `${size}: the webhook offers no second display`,
      );
      check(!(await inDom(first)), `${size}: the record shows no secret`);
      await page.reload();
      await list.waitFor();
      check(!(await inDom(first)), `${size}: a reload shows no secret`);

      // 6. A new secret: wrong hours stay in the form; then the new secret shows
      //    and a reload with the drawer open takes it away for good.
      await page.getByRole("button", { name: ADDRESS }).click();
      await button("New secret…").click();
      check(
        (await drawer.getByLabel("Hours that the old secret").inputValue()) ===
          "24",
        `${size}: the old secret signs for 24 hours by default`,
      );
      await drawer.getByLabel("Hours that the old secret").fill("25");
      await button("Make a new secret").click();
      await drawer.getByText("Give a whole number of hours").waitFor();
      await drawer.getByLabel("Hours that the old secret").fill("2");
      await shot(`webhooks-rotate-${size}`);
      await button("Make a new secret").click();
      await secretOnPage().waitFor();
      const second = await secretOnPage().innerText();
      secrets.add(second);
      check(second !== first, `${size}: the rotation shows another secret`);
      await page.reload();
      await list.waitFor();
      check(!(await inDom(second)), `${size}: a reload drops an open secret`);
      await page.getByRole("button", { name: ADDRESS }).click();
      const details = await drawer.innerText();
      check(
        details.includes("Still signs until") &&
          (await button("Show the secret").count()) === 0,
        `${size}: the record says how long the old secret signs, and shows none`,
      );
      await shot(`webhooks-view-${size}`);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });

      // 7. A secret that nobody read, as after an approved proposal: one click
      //    shows it, and a secret that somebody else read meanwhile is gone.
      const unread = async () => {
        await page.evaluate(() => {
          const key = "preview:webhooks";
          const items = JSON.parse(sessionStorage.getItem(key));
          sessionStorage.setItem(
            key,
            JSON.stringify(
              items.map((item, index) => ({
                ...item,
                secretUnshown: index === 0,
              })),
            ),
          );
        });
        await page.reload();
        await page.getByRole("button", { name: "stock.shop.example" }).click();
        await button("Show the secret").waitFor();
      };
      await unread();
      check(
        (await list.innerText()).includes("Secret not read"),
        `${size}: the list marks a secret that nobody read`,
      );
      await shot(`webhooks-unread-${size}`);
      await button("Show the secret").click();
      await secretOnPage().waitFor();
      secrets.add(await secretOnPage().innerText());
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      check(
        !(await inDom([...secrets].at(-1))),
        `${size}: Escape takes the secret out of the page`,
      );
      await unread();
      await page.evaluate(() => {
        const items = JSON.parse(sessionStorage.getItem("preview:webhooks"));
        sessionStorage.setItem(
          "preview:webhooks",
          JSON.stringify(
            items.map((item) => ({ ...item, secretUnshown: false })),
          ),
        );
      });
      await button("Show the secret").click();
      await drawer.getByText("Somebody read this secret before").waitFor();
      check(
        (await secretOnPage().count()) === 0,
        `${size}: a secret that somebody read shows no more`,
      );
      await button("Done").click();

      // 8. Leaving the page with a secret open and coming back shows none.
      await unread();
      await button("Show the secret").click();
      await secretOnPage().waitFor();
      const left = await secretOnPage().innerText();
      secrets.add(left);
      await page.goto(`${ORIGIN}/settings-preview.html?page=api-keys`);
      await page.goBack();
      await list.waitFor();
      check(!(await inDom(left)), `${size}: Back shows no secret`);

      // 9. A failing webhook restarts; a delete asks first and then removes it.
      await page
        .getByRole("button", { name: "books.accountant.example" })
        .click();
      await button("Restart").click();
      await drawer.getByText("90 delivered, 12 waiting, 0 failed").waitFor();
      check(
        (await button("Restart").count()) === 0,
        `${size}: the restarted webhook is active, and its posts wait`,
      );
      await button("Delete…").click();
      await drawer.getByText("Delete this webhook?").waitFor();
      await shot(`webhooks-delete-${size}`);
      await button("Delete webhook").click();
      await drawer.waitFor({ state: "detached" });
      check(
        !(await list.innerText()).includes("books.accountant.example"),
        `${size}: the deleted webhook is gone`,
      );

      // 10. A change that another person made first says so.
      await page.getByRole("button", { name: "stock.shop.example" }).click();
      await page.evaluate(() => {
        const items = JSON.parse(sessionStorage.getItem("preview:webhooks"));
        sessionStorage.setItem(
          "preview:webhooks",
          JSON.stringify(
            items.map((item) => ({ ...item, revision: item.revision + 1 })),
          ),
        );
      });
      await button("Delete…").click();
      await button("Delete webhook").click();
      await drawer.getByText("Another person changed this webhook.").waitFor();
      check(true, `${size}: a stale change says that another person was first`);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });

      // 11. The keyboard alone: open, fill in, choose an event, add, copy, close.
      await open("settings-preview.html?page=webhooks&scenario=empty");
      const add = page.getByRole("button", { name: "Add webhook" });
      await add.waitFor();
      await add.focus();
      await page.keyboard.press("Enter");
      await drawer.waitFor();
      const focused = () =>
        page.evaluate(() => {
          const element = document.activeElement;
          return (
            element?.id ||
            element?.closest("label")?.textContent ||
            element?.textContent ||
            ""
          );
        });
      const tabTo = async (name) => {
        for (let step = 0; step < 30; step += 1) {
          if ((await focused()) === name) return;
          await page.keyboard.press("Tab");
        }
        throw new Error(
          `Tab does not reach ${name}; it is on ${await focused()}`,
        );
      };
      await tabTo("webhook-url");
      await page.keyboard.type(ADDRESS);
      await tabTo("Refunds");
      await page.keyboard.press("Space");
      await tabTo("Add webhook");
      await page.keyboard.press("Enter");
      await secretOnPage().waitFor();
      const typed = await secretOnPage().innerText();
      secrets.add(typed);
      check((await focused()) === "Copy", `${size}: the focus goes to Copy`);
      await page.keyboard.press("Enter");
      await button("Copied").waitFor();
      await tabTo("Done");
      await page.keyboard.press("Enter");
      await drawer.waitFor({ state: "detached" });
      check(
        !(await inDom(typed)) &&
          (await list.innerText()).includes("Orders, Refunds"),
        `${size}: the keyboard adds a webhook, copies its secret and closes it`,
      );

      // The API keys page shares the one-time display and the form.
      await open("settings-preview.html?page=api-keys");
      await page.getByRole("button", { name: "New key" }).click();
      await button("Create key").click();
      await drawer.getByText("Give the key a name").waitFor();
      await drawer.getByLabel("Name").fill("Stock system");
      await drawer.getByRole("checkbox", { name: "Read products" }).check();
      await button("Create key").click();
      const key = drawer.locator('code[aria-label="API key"]');
      await key.waitFor();
      const keyText = await key.innerText();
      await shot(`api-key-${size}`);
      await button("Done").click();
      await drawer.waitFor({ state: "detached" });
      check(!(await inDom(keyText)), `${size}: an API key is gone after Done`);

      // 12. The site lists of the Checkout page: a wrong origin gives the rule,
      //     a site is added and removed, and a site twice is refused.
      await open("commerce-preview.html?page=checkout");
      const sites = page.getByRole("region", { name: "Sites" });
      await sites.waitFor();
      const field = sites.getByLabel("Site address").first();
      const addSite = sites.getByRole("button", { name: "Add site" }).first();
      for (const wrong of [
        "http://shop.example",
        "https://shop.example/",
        "https://shop.example/pay",
        "https://*.shop.example",
      ]) {
        await field.fill(wrong);
        await addSite.click();
        await sites
          .getByText("No path, no final slash and no wildcard")
          .waitFor();
        check(
          (await field.getAttribute("aria-invalid")) === "true",
          `${size}: ${wrong} is refused with the rule of the form`,
        );
        await field.fill("");
      }
      await field.fill("https://shop.example/pay");
      await addSite.click();
      await sites.scrollIntoViewIfNeeded();
      await noSideScroll(`${size} sites`);
      await shot(`sites-wrong-${size}`);
      // The keyboard adds a site: Enter in the field, and the field keeps focus.
      await field.fill("https://shop.example");
      await field.press("Enter");
      const items = sites.getByRole("list").first();
      await items.getByText("https://shop.example", { exact: true }).waitFor();
      check(
        (await field.inputValue()) === "" &&
          (await field.evaluate((input) => input === document.activeElement)),
        `${size}: Enter adds the site, and the field keeps the focus`,
      );
      await field.fill("https://shop.example");
      await field.press("Enter");
      await sites.getByText("This site is already in the list.").waitFor();
      await field.fill("https://www.shop.example:8443");
      await field.press("Enter");
      await items.getByText("https://www.shop.example:8443").waitFor();
      await shot(`sites-list-${size}`);
      await sites
        .getByRole("button", {
          name: "Remove https://shop.example",
          exact: true,
        })
        .press("Enter");
      await items
        .getByText("https://shop.example", { exact: true })
        .waitFor({ state: "detached" });
      check(
        (await items.innerText()).includes("https://www.shop.example:8443"),
        `${size}: the keyboard removes one site and keeps the other`,
      );

      // 13. Another person changed the list: the page says so, saves nothing and
      //     offers to read it again, which shows the other person's site.
      await open("commerce-preview.html?page=checkout&sites=stale");
      await sites.waitFor();
      await field.fill("https://shop.example");
      await addSite.click();
      await sites
        .getByText("Another person changed the list. Read it again.")
        .waitFor();
      check(
        await addSite.isDisabled(),
        `${size}: a stale list takes no change`,
      );
      await shot(`sites-stale-${size}`);
      await sites.getByRole("button", { name: "Read it again" }).click();
      await items.getByText("https://other.example").waitFor();
      check(
        (await field.inputValue()) === "https://shop.example",
        `${size}: the typed site stays after the list was read again`,
      );
      await addSite.click();
      await items.getByText("https://shop.example", { exact: true }).waitFor();
      check(
        (await items.innerText()).includes("https://other.example"),
        `${size}: both sites are in the list`,
      );
    }
  };
  await journey().catch(fail);

  check(
    secrets.size === 10,
    `each display made its own secret (${secrets.size})`,
  );
  for (const secret of secrets)
    check(
      !consoleLines.some((line) => line.includes(secret)),
      "no console line holds a secret",
    );
  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved };
};
