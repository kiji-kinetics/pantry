// A Portal tab stays open while a release replaces the Portal's code files.
// The tab then opens a page that it did not open before. The person must see
// the page, not the error page "Something went wrong": the tab reloads into
// the new release (surfaces/portal/ui/stale-release.ts).
//
// It runs on the built Portal, served by serve-portal-assets.mjs, whose
// `POST /__release` is the release. The pages are those of the demo, so no
// backend runs. Each case has its own browser context: its own session
// storage and HTTP cache.
//
//   node scripts/production-simulation/run-journeys.mjs --id stale-release-browser
//
// The cases:
//   release         a release, then a new page.
//   earlier-reload  one code request of the tab failed and the tab reloaded,
//                   in the same release; then a release, then a new page.
//   old-code-error  after a release, the old code of a page loads but cannot
//                   render.
//   missing-file    a code file is missing from the current release itself:
//                   the tab reloads one time, the error page stays, and "Try
//                   again" loads the page when the file is back.
const DEMO = "/demo";
const PAGE_WAIT_MS = 20_000;

/** The pages that the cases open: the sidebar link and a part of the page. */
const REGISTER = {
  link: "Register",
  part: (tab) => tab.getByRole("button", { name: /Maple financier/u }).first(),
};
const PRODUCTS = {
  link: "Products",
  part: (tab) => tab.getByRole("table").first(),
};

async function release(page, to) {
  const response = await page.request.post(
    `${globalThis.bakeryBase}/__release?to=${to}`,
  );
  if (!response.ok())
    throw new Error(
      `/__release answered ${response.status()}: serve the built Portal with serve-portal-assets.mjs.`,
    );
}

/**
 * Runs in the tab from the first paint, so that a click on the sidebar that
 * cannot land says why. It reports each load of the tab, each time that the
 * link left the page (the element that took it, and the links after it), the
 * changes of the page and the place of the link in each second, and the first
 * errors of the page. This report gave the cause of two CI failures of
 * December 2026: see `demoTab`.
 */
function watchSidebar() {
  if (window !== window.top) return;
  const start = performance.now();
  const loads = JSON.parse(sessionStorage.getItem("__sidebarLoads") ?? "[]");
  loads.push(Math.round(performance.timeOrigin) % 1_000_000);
  sessionStorage.setItem("__sidebarLoads", JSON.stringify(loads.slice(-12)));
  const watch = {
    loads: loads.length,
    loadTimes: loads.slice(-12),
    replaced: 0,
    roots: [],
    errors: [],
    seconds: [],
  };
  window.__sidebarWatch = watch;
  const note = (list, item) => {
    if (list.length < 8) list.push(item);
  };
  let changes = 0;
  setInterval(() => {
    const box = findLink()?.getBoundingClientRect();
    watch.seconds.push({
      t: Math.round((performance.now() - start) / 1000),
      changes,
      link:
        box === undefined ? null : [box.x, box.y, box.width].map(Math.round),
    });
    watch.seconds = watch.seconds.slice(-6);
    changes = 0;
  }, 1000);
  addEventListener("error", (event) => note(watch.errors, event.message));
  addEventListener("unhandledrejection", (event) =>
    note(watch.errors, String(event.reason?.message ?? event.reason)),
  );
  const name = (node) =>
    `${node.nodeName.toLowerCase()}.${String(node.className).split(" ")[0]}`;
  const findLink = () =>
    document.querySelector('nav a[data-surface-target="nav:register"]');
  let link = null;
  new MutationObserver((records) => {
    changes += records.length;
    if (link?.isConnected) return;
    if (link !== null) {
      watch.replaced += 1;
      const root = records
        .flatMap((record) => [...record.removedNodes])
        .find((node) => node.contains?.(link));
      note(watch.roots, {
        t: Math.round(performance.now() - start),
        root: root === undefined ? null : name(root),
        parent: link.parentElement === null ? null : name(link.parentElement),
        links: [...document.querySelectorAll("nav a.console-nav-item")]
          .map((a) => `${a.dataset.surfaceTarget}:${a.textContent.trim()}`)
          .join(" "),
      });
    }
    link = findLink();
  }).observe(document, { childList: true, subtree: true });
}

/**
 * A tab on the demo's first page, with the count of its page loads. The
 * voice button is the last part that the page loads: its code comes after
 * the heading shows. Without the wait, `codeOf` counted that code as code of
 * the Register. On a slow runner, missing-file then took it away before the
 * click: the first page itself became the error page, without a sidebar.
 */
async function demoTab(page) {
  const context = await page.context().browser().newContext();
  // A new context starts at Playwright's 30 s. Give it the wait of the
  // harness's own page (JOURNEY_WAIT_MS of scripts/lib/browser-journey.mjs):
  // on a CI runner the demo page rendered again for more than 30 s, and a
  // click on the sidebar waited for it (CI run 47851233972).
  context.setDefaultTimeout(120_000);
  const tab = await context.newPage();
  await tab.addInitScript(watchSidebar);
  const state = { loads: 0 };
  tab.on("load", () => {
    state.loads += 1;
  });
  await tab.setViewportSize({ width: 1440, height: 1000 });
  await tab.goto(`${globalThis.bakeryBase}${DEMO}`);
  await tab.getByRole("heading", { level: 1, name: "Today" }).waitFor();
  await tab.getByRole("button", { name: /^Voice control stopped/u }).waitFor();
  return { context, tab, state };
}

function entryOf(tab) {
  return tab.evaluate(
    () =>
      [...document.querySelectorAll('script[type="module"][src]')]
        .map((script) => new URL(script.src).pathname)
        .find((path) => path.startsWith("/assets/")) ?? null,
  );
}

async function openPage(tab, target) {
  try {
    await tab
      .getByRole("navigation")
      .getByRole("link", { name: target.link, exact: true })
      .first()
      .click();
  } catch (error) {
    const watch = await tab
      .evaluate(() => ({
        ...window.__sidebarWatch,
        busy: document.querySelector('[aria-busy="true"]') !== null,
        url: location.pathname,
      }))
      .catch((reason) => String(reason));
    throw new Error(
      `${error.message}\nThe sidebar while the click waited: ${JSON.stringify(watch)}`,
    );
  }
}

/** What the person sees after the page had time to load. */
async function seen(tab, target) {
  const page = await target
    .part(tab)
    .waitFor({ timeout: PAGE_WAIT_MS })
    .then(
      () => true,
      () => false,
    );
  const errorPage = await tab
    .getByRole("heading", { name: "Something went wrong" })
    .isVisible();
  return { page, errorPage, entry: await entryOf(tab) };
}

/** The code files that a page asks for when the tab first opens it. */
async function codeOf(page, target) {
  const { context, tab } = await demoTab(page);
  const files = new Set();
  tab.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/assets\/.+\.(?:js|css)$/u.test(path)) files.add(path);
  });
  await openPage(tab, target);
  await target.part(tab).waitFor();
  await context.close();
  if (files.size === 0)
    throw new Error(`${target.link} asked for no code file of its own.`);
  return files;
}

/** Answers the requests for `files` with `answer` until the returned function runs. */
async function answerCode(tab, files, answer) {
  const handler = (route) => {
    const path = new URL(route.request().url()).pathname;
    return files.has(path) ? answer(route, path) : route.fallback();
  };
  await tab.route("**/assets/**", handler);
  return () => tab.unroute("**/assets/**", handler);
}

const missingFile = (route) =>
  route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><title>Kiji Pantry</title>",
  });

async function releaseCase(page) {
  await release(page, 0);
  const { context, tab, state } = await demoTab(page);
  const before = await entryOf(tab);
  await release(page, 1);
  await openPage(tab, REGISTER);
  const after = await seen(tab, REGISTER);
  await tab.screenshot({ path: `${globalThis.bakeryEvidence}/release.png` });
  await context.close();
  return { case: "release", before, ...after, loads: state.loads };
}

async function earlierReloadCase(page, registerCode) {
  await release(page, 0);
  const { context, tab, state } = await demoTab(page);
  const before = await entryOf(tab);
  // One failed request for the code of the Register, as on a network that
  // drops. The requests work again from the reload.
  let fails = true;
  tab.on("request", (request) => {
    if (request.isNavigationRequest()) fails = false;
  });
  await answerCode(tab, registerCode, (route) =>
    fails ? route.abort("connectionreset") : route.fallback(),
  );
  await openPage(tab, REGISTER);
  const first = await seen(tab, REGISTER);
  const loadsBeforeRelease = state.loads;
  await release(page, 1);
  await openPage(tab, PRODUCTS);
  const after = await seen(tab, PRODUCTS);
  await tab.screenshot({
    path: `${globalThis.bakeryEvidence}/earlier-reload.png`,
  });
  await context.close();
  return {
    case: "earlier-reload",
    before,
    first,
    loadsBeforeRelease,
    ...after,
    loads: state.loads,
  };
}

async function oldCodeErrorCase(page, registerCode) {
  await release(page, 0);
  const { context, tab, state } = await demoTab(page);
  const before = await entryOf(tab);
  await release(page, 1);
  // The old files of the Register still load, but the page cannot render.
  await answerCode(tab, registerCode, (route, path) =>
    path.endsWith(".css")
      ? route.fulfill({ status: 200, contentType: "text/css", body: "" })
      : route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: "export {};",
        }),
  );
  await openPage(tab, REGISTER);
  const after = await seen(tab, REGISTER);
  await tab.screenshot({
    path: `${globalThis.bakeryEvidence}/old-code-error.png`,
  });
  await context.close();
  return { case: "old-code-error", before, ...after, loads: state.loads };
}

async function missingFileCase(page, registerCode) {
  await release(page, 0);
  const { context, tab, state } = await demoTab(page);
  const before = await entryOf(tab);
  const restore = await answerCode(tab, registerCode, missingFile);
  await openPage(tab, REGISTER);
  const error = tab.getByRole("heading", { name: "Something went wrong" });
  const errorPage = await error.waitFor({ timeout: PAGE_WAIT_MS }).then(
    () => true,
    () => false,
  );
  // The error page stays: the tab does not reload again.
  await tab.waitForTimeout(4_000);
  const stays = await error.isVisible();
  const loadsWithError = state.loads;
  await tab.screenshot({
    path: `${globalThis.bakeryEvidence}/missing-file.png`,
  });
  await restore();
  if (stays) await tab.getByRole("button", { name: "Try again" }).click();
  const after = await seen(tab, REGISTER);
  await context.close();
  return {
    case: "missing-file",
    before,
    errorPageShown: errorPage,
    errorPageStays: stays,
    loadsWithError,
    ...after,
    loads: state.loads,
  };
}

async function verifyStaleReleaseBrowser(page) {
  const registerCode = await codeOf(page, REGISTER);
  const cases = [
    await releaseCase(page),
    await earlierReloadCase(page, registerCode),
    await oldCodeErrorCase(page, registerCode),
    await missingFileCase(page, registerCode),
  ];
  await release(page, 0);
  const problems = [];
  // After a release, the person sees the page, in the new release, after one reload.
  for (const result of cases.slice(0, 3)) {
    if (!result.page || result.errorPage)
      problems.push(
        `${result.case}: the person sees ${result.errorPage ? "the error page" : "no page"} after the release.`,
      );
    else if (result.entry === result.before)
      problems.push(`${result.case}: the tab still runs the old release.`);
  }
  const [fresh, earlier, , missing] = cases;
  if (fresh.loads !== 2)
    problems.push(`release: the tab loaded ${fresh.loads} times, not 2.`);
  if (!earlier.first.page || earlier.loadsBeforeRelease !== 2)
    problems.push(
      "earlier-reload: the tab did not reload into the page after the failed request.",
    );
  if (!missing.errorPageShown || !missing.errorPageStays)
    problems.push("missing-file: the error page does not stay.");
  if (missing.loadsWithError > 2)
    problems.push(
      `missing-file: the tab loaded ${missing.loadsWithError} times with the file missing.`,
    );
  if (!missing.page || missing.errorPage)
    problems.push('missing-file: "Try again" did not load the page.');
  if (problems.length > 0)
    throw new Error(
      `${problems.join(" ")} ${JSON.stringify({ cases }, null, 2)}`,
    );
  return { result: "passed", registerFiles: registerCode.size, cases };
}
