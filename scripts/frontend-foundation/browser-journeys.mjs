#!/usr/bin/env node

import { runBrowserCli } from "../browser-cli.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

const root = resolve(dirname(new URL(import.meta.url).pathname), "../..");
// `--account-setup` runs only the setup dialog and the invitation page
// journey, on the Portal alone, with its own artifact folder.
const accountSetupOnly = process.argv.includes("--account-setup");
// `--portal` runs only the Portal journeys (the operator's work, the navigation
// and the widths of the pages), on the Portal alone, with its own artifact
// folder.
const portalOnly = process.argv.includes("--portal");
// `--demo` runs only the demo of a presentation (`apps/portal/src/demo`), on
// the Portal alone. Run it after a change to the example data.
const demoOnly = process.argv.includes("--demo");
// `--languages` runs only the language journeys of Plan 101: on the demo, the
// account menu's 日本語, a reload, a phone and 320 px, and English again; on
// the Portal fixture, the sentences that the server words on Today.
const languagesOnly = process.argv.includes("--languages");
// `--language-sweep` lists the English that each demo page still shows in
// Japanese, in output/portal-japanese/sweep.json. It is a measure, not a check.
const languageSweepOnly = process.argv.includes("--language-sweep");
// `--packing-slip` runs only the gift order journey of Plan 190 on the demo:
// the ticket, the order page, and the packing slip and the card as PDF files
// in output/plan-190.
const packingSlipOnly = process.argv.includes("--packing-slip");
const packingSlipDir = join(root, "output/plan-190");
const storefrontUrl = (
  process.env.PANTRY_STOREFRONT_URL ?? "http://cafe.localhost:3001"
).replace(/\/$/u, "");
const portalUrl = (
  process.env.PANTRY_PORTAL_URL ?? "http://127.0.0.1:3103"
).replace(/\/$/u, "");
const artifactDir = join(
  root,
  accountSetupOnly
    ? "output/playwright/account-setup"
    : portalOnly
      ? "output/playwright/portal-pages"
      : demoOnly
        ? "output/playwright/demo"
        : languagesOnly || languageSweepOnly
          ? "output/portal-japanese"
          : packingSlipOnly
            ? "output/plan-190/browser"
            : "output/playwright/frontend-foundation",
);
const daemonDir = join(artifactDir, "daemon");
const session = `frontend-foundation-${process.pid}`;
const storefrontFixture = join(
  root,
  "scripts/frontend-foundation/storefront-fixture.js",
);
const portalFixture = join(
  root,
  "scripts/frontend-foundation/portal-fixture.js",
);
const cafeJourney = join(root, "scripts/frontend-foundation/cafe-journey.js");
const checkoutBuilderJourney = join(
  root,
  "scripts/frontend-foundation/checkout-builder-journey.js",
);
const storeJourney = join(root, "scripts/frontend-foundation/store-journey.js");
const storeSoldoutFixture = join(
  root,
  "scripts/frontend-foundation/store-soldout-fixture.js",
);
const storeSoldoutJourney = join(
  root,
  "scripts/frontend-foundation/store-soldout-journey.js",
);
const storeEmptyFixture = join(
  root,
  "scripts/frontend-foundation/store-empty-fixture.js",
);
const storeEmptyJourney = join(
  root,
  "scripts/frontend-foundation/store-empty-journey.js",
);
const portalJourney = join(
  root,
  "scripts/frontend-foundation/portal-journey.js",
);
const portalNavigationJourney = join(
  root,
  "scripts/frontend-foundation/portal-navigation-journey.js",
);
const portalPagesJourney = join(
  root,
  "scripts/frontend-foundation/portal-pages-journey.js",
);
const portalUiJourney = join(
  root,
  "scripts/frontend-foundation/portal-ui-journey.js",
);
const demoJourney = join(root, "scripts/frontend-foundation/demo-journey.js");
const packingSlipJourney = join(
  root,
  "scripts/frontend-foundation/packing-slip-journey.js",
);
const costsChangesJourney = join(
  root,
  "scripts/frontend-foundation/costs-changes-journey.js",
);
const languageJourney = join(
  root,
  "scripts/frontend-foundation/language-journey.js",
);
const languageSweep = join(
  root,
  "scripts/frontend-foundation/language-sweep.js",
);
const serverTextJourney = join(
  root,
  "scripts/frontend-foundation/server-text-journey.js",
);
const serverTextPreviewJourney = join(
  root,
  "scripts/frontend-foundation/server-text-preview-journey.js",
);
const accountSetupBundle = join(artifactDir, "account-setup-journey.js");

mkdirSync(daemonDir, { recursive: true });

const cliEnv = {
  ...process.env,
  PWTEST_DAEMON_SESSION_DIR: daemonDir,
  PLAYWRIGHT_BROWSERS_PATH:
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    join(homedir(), "Library/Caches/ms-playwright"),
};

async function main() {
  try {
    if (
      !accountSetupOnly &&
      !portalOnly &&
      !demoOnly &&
      !languagesOnly &&
      !languageSweepOnly &&
      !packingSlipOnly
    )
      await assertTargetAvailable(
        `${storefrontUrl}/store/cafe`,
        "storefront",
        "pnpm site",
      );
    await assertTargetAvailable(`${portalUrl}/portal`, "portal", "pnpm site");
    runCli("open", [
      "data:text/html,<title>Frontend foundation fixture</title>",
    ]);
    if (accountSetupOnly) {
      process.stdout.write(`[frontend] account setup targets ${portalUrl}\n`);
      runCli("run-code", ["--filename", portalFixture]);
      const accountSetup = runCli("run-code", [accountSetupBrowserCommand()]);
      writeFileSync(
        join(artifactDir, "report.json"),
        JSON.stringify({ result: "passed", portalUrl, accountSetup }, null, 2),
      );
      process.stdout.write("Account setup browser journey passed.\n");
      return;
    }
    if (demoOnly) {
      process.stdout.write(`[frontend] demo journey targets ${portalUrl}\n`);
      // The journey reads the address of the Portal from the open page.
      runCli("goto", [`${portalUrl}/portal`]);
      const demo = checkDemo();
      const costsChanges = checkCostsChanges();
      writeFileSync(
        join(artifactDir, "report.json"),
        JSON.stringify(
          { result: "passed", portalUrl, demo, costsChanges },
          null,
          2,
        ),
      );
      process.stdout.write("Demo browser journey passed.\n");
      return;
    }
    if (packingSlipOnly) {
      process.stdout.write(
        `[frontend] packing slip journey targets ${portalUrl}\n`,
      );
      runCli("goto", [`${portalUrl}/portal`]);
      const packingSlip = checkPackingSlip();
      writeFileSync(
        join(packingSlipDir, "packing-slip-journey.json"),
        JSON.stringify({ result: "passed", portalUrl, packingSlip }, null, 2),
      );
      process.stdout.write("Packing slip browser journey passed.\n");
      return;
    }
    if (languageSweepOnly) {
      process.stdout.write(`[frontend] language sweep targets ${portalUrl}\n`);
      runCli("goto", [`${portalUrl}/portal`]);
      const sweep = runCli("run-code", ["--filename", languageSweep]);
      writeFileSync(
        join(artifactDir, "sweep.json"),
        JSON.stringify(sweep, null, 2),
      );
      for (const [name, count] of Object.entries(sweep.counts))
        process.stdout.write(`  ${count}\t${name}\n`);
      process.stdout.write(`English texts left: ${sweep.total}.\n`);
      return;
    }
    if (languagesOnly) {
      process.stdout.write(
        `[frontend] language journey targets ${portalUrl}\n`,
      );
      runCli("goto", [`${portalUrl}/portal`]);
      const languages = checkLanguages();
      writeFileSync(
        join(artifactDir, "report.json"),
        JSON.stringify({ result: "passed", portalUrl, languages }, null, 2),
      );
      process.stdout.write("Language browser journey passed.\n");
      return;
    }
    if (portalOnly) {
      process.stdout.write(`[frontend] portal journey targets ${portalUrl}\n`);
      runCli("run-code", ["--filename", portalFixture]);
      const portal = checkPortal();
      writeFileSync(
        join(artifactDir, "report.json"),
        JSON.stringify({ result: "passed", portalUrl, portal }, null, 2),
      );
      process.stdout.write("Portal browser journey passed.\n");
      return;
    }
    process.stdout.write(
      `[frontend] browser journeys target ${storefrontUrl} and ${portalUrl}\n`,
    );
    runCli("run-code", ["--filename", storefrontFixture]);

    runCli("goto", [`${storefrontUrl}/store/cafe`]);
    const cafe = runCli("run-code", ["--filename", cafeJourney]);
    assertCheck(
      cafe.flavorMenuImagePresent &&
        cafeMenuItems().every(
          cafe.flavorMenuText.includes.bind(cafe.flavorMenuText),
        ),
      "café journey presents all twelve French–Taiwanese menu items",
    );
    assertCheck(
      cafe.quoteTotal === "¥1,925",
      "café journey quotes a mixed-flavor pickup order with oat milk",
    );
    assertCheck(
      cafe.languageRestored &&
        cafe.restoredQuantity === "3" &&
        cafe.restoredOatMilk,
      "café journey restores bilingual state, mixed-flavor quantities, and oat milk after review",
    );
    assertCheck(
      cafe.noHorizontalOverflow,
      "café journey fits the browser viewport",
    );

    runCli("screenshot", ["--filename", join(artifactDir, "cafe.png")]);
    runCli("goto", [
      `${portalUrl}/cafe-preview.html?page=menus&shop=${encodeURIComponent(`${storefrontUrl}/store/cafe`)}`,
    ]);
    const builder = runCli("run-code", ["--filename", checkoutBuilderJourney]);
    assertCheck(
      builder.preview.backgroundColor === "rgb(162, 59, 42)" &&
        builder.preview.borderRadius === "22px" &&
        builder.paleRefused &&
        builder.published &&
        builder.phoneFits,
      "the checkout builder previews a design on the shop's page, refuses a pale accent and publishes",
    );
    runCli("goto", [`${storefrontUrl}/store/shipping`]);
    const store = runCli("run-code", ["--filename", storeJourney]);
    assertCheck(
      store.cardCount === 5 && store.keyboardSelected,
      "store journey renders five gift boxes and selects one by keyboard",
    );
    assertCheck(
      store.mixedBasket && store.quantity.startsWith("2"),
      "store journey keeps mixed basket lines and removes one before quoting",
    );
    assertCheck(
      store.validationFocus,
      "store journey focuses the first invalid field on an empty address submit",
    );
    assertCheck(
      store.quoteTotal === "¥11,974" &&
        store.carrierVisible &&
        store.matchaLineVisible,
      "store journey quotes the matcha box with the carrier and landed total",
    );
    assertCheck(
      store.selectionRestored &&
        store.recipient === "Aiko Sato" &&
        store.postalCode === "018957",
      "store journey restores the flavored selection and edits the shipping address",
    );
    assertCheck(
      store.noHorizontalOverflow && store.mobileFits,
      "store journey fits desktop and mobile viewports",
    );

    runCli("screenshot", ["--filename", join(artifactDir, "shipping.png")]);
    runCli("run-code", ["--filename", storeSoldoutFixture]);
    runCli("goto", [`${storefrontUrl}/store/shipping`]);
    const soldout = runCli("run-code", ["--filename", storeSoldoutJourney]);
    assertCheck(
      soldout.soldOutBadge && soldout.matchaDisabled,
      "store journey renders the sold-out box with a disabled control",
    );
    assertCheck(
      soldout.gingerEnabled && soldout.fallbackSummary,
      "store journey keeps other boxes purchasable and falls back to an available selection",
    );

    runCli("run-code", ["--filename", storeEmptyFixture]);
    runCli("goto", [`${storefrontUrl}/store/shipping`]);
    const empty = runCli("run-code", ["--filename", storeEmptyJourney]);
    assertCheck(
      empty.emptyStateVisible && empty.recovered,
      "store journey renders the empty catalog and recovers through Check again",
    );

    runCli("run-code", ["--filename", portalFixture]);
    const accountSetup = runCli("run-code", [accountSetupBrowserCommand()]);
    const portal = checkPortal();
    writeFileSync(
      join(artifactDir, "report.json"),
      JSON.stringify(
        {
          result: "passed",
          cafe,
          builder,
          store,
          soldout,
          empty,
          accountSetup,
          portal,
        },
        null,
        2,
      ),
    );
    process.stdout.write("Frontend foundation browser journeys passed.\n");
  } catch (error) {
    writeFileSync(
      join(artifactDir, "report.json"),
      JSON.stringify(
        {
          result: "failed",
          error: error instanceof Error ? error.message : String(error),
        },
        null,
        2,
      ),
    );
    try {
      runCli("snapshot");
      runCli("screenshot", ["--filename", join(artifactDir, "failure.png")]);
    } catch {
      // Preserve the original failure when the browser could not start.
    }
    throw error;
  } finally {
    closeBrowser();
  }
}

/** Runs the Portal journeys and asserts what the operator sees. */
function checkPortal() {
  runCli("goto", [`${portalUrl}/portal?p21_auth=1&p21_provider=1`]);
  const portal = runCli("run-code", ["--filename", portalJourney]);
  runCli("screenshot", ["--filename", join(artifactDir, "portal.png")]);
  const workspace = "/portal/cafe-browser-lab/main";
  assertCheck(
    portal.organisationHeadLinks === 0 && portal.todayPath === workspace,
    "portal journey opens Today of the workspace from the organisation list without linking organisation names",
  );
  assertCheck(
    portal.stepUpApplied,
    "an approval that signs in on the page applies the change after the return",
  );
  assertCheck(
    portal.otherOrganisationClean,
    "a late approval shows no action on the page of another organisation",
  );
  assertCheck(
    portal.oldLinkApprovals === 2,
    "a saved link to the old Operations page shows both approvals on Today",
  );
  assertCheck(
    portal.applied && !portal.receiptClaimed,
    "one click approves and applies a change without an invented provider receipt",
  );
  assertCheck(
    portal.decisionsLeft === 0 &&
      portal.activityTexts.length === 4 &&
      ["Accepted", "Rejected"].every((label) =>
        portal.activityTexts.some((text) => text.endsWith(label)),
      ),
    "a rejection asks again, and each decision moves to the recent activity",
  );
  assertCheck(
    portal.integrationsPath === `${workspace}/integrations` &&
      portal.integrationsOverview,
    "the Settings entry opens on the connected accounts and the app catalogue",
  );
  assertCheck(
    portal.driveSearch,
    "integrations search finds Google Drive through its file aliases",
  );
  assertCheck(
    portal.driveDetail && portal.backRestored,
    "integrations journey opens Google Drive detail and returns focus to its tile",
  );
  assertCheck(
    portal.drawerPath === workspace,
    "the phone drawer starts closed, opens Today and closes",
  );
  assertCheck(
    portal.todayFits && portal.todayMobileFits && portal.integrationsMobileFits,
    "Today fits the desktop and the phone, and the integrations page the phone",
  );
  const navigation = checkPortalNavigation(workspace);
  const pages = runCli("run-code", ["--filename", portalPagesJourney]);
  assertCheck(
    pages.status === "passed",
    "each main page and record opens at its address and fits 320 px and 720 px",
  );
  // This journey sets the clock of the browser, so it runs after those.
  const ui = runCli("run-code", ["--filename", portalUiJourney]);
  assertCheck(
    ui.status === "passed",
    "the previews: checkout, access, orders, agents, knowledge, Today, Bakes and the sidebar",
  );
  for (const check of ui.checks) process.stdout.write(`  - ${check}\n`);
  const demo = checkDemo();
  const packingSlip = checkPackingSlip();
  const costsChanges = checkCostsChanges();
  const languages = checkLanguages();
  return {
    work: portal,
    navigation,
    pages,
    ui,
    demo,
    packingSlip,
    costsChanges,
    languages,
  };
}

/** The demo of a presentation, in its own browser context. */
function checkDemo() {
  const demo = runCli("run-code", ["--filename", demoJourney]);
  for (const problem of demo.problems) process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    demo.status === "passed",
    "the demo: each page is full, no read goes unanswered, a sale and a bake show on the other pages, and no request leaves the tab",
  );
  return demo;
}

/**
 * A gift order on the demo (Plan 190 phase 2): the ticket, the order page, and
 * the packing slip and the card as the PDF files that the browser prints.
 */
function checkPackingSlip() {
  mkdirSync(packingSlipDir, { recursive: true });
  const slip = runCli("run-code", ["--filename", packingSlipJourney]);
  for (const problem of slip.problems) process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    slip.status === "passed",
    "the gift order: the ticket and the order page show the gift, the packing slip of a gift prints no price, the card prints the message alone, and another order's slip prints its total",
  );
  // The paper of each PDF file, in points: A4 and a Japanese postcard.
  const pages = {};
  for (const [name, width, height] of [
    ["gift-packing-slip", 595, 842],
    ["gift-packing-slip-ja", 595, 842],
    ["packing-slip", 595, 842],
    ["gift-card", 283, 420],
  ]) {
    const file = join(packingSlipDir, `${name}.pdf`);
    const boxes = [
      ...readFileSync(file, "latin1").matchAll(
        /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/gu,
      ),
    ].map((box) => [Math.round(Number(box[1])), Math.round(Number(box[2]))]);
    pages[name] = { file, boxes };
    assertCheck(
      boxes.length === 1 && boxes[0][0] === width && boxes[0][1] === height,
      `${name}.pdf is one page of ${width} × ${height} points`,
    );
  }
  return { ...slip, pages };
}

/** The demo's Costs page while a second person saves (KIT-04). */
function checkCostsChanges() {
  const costs = runCli("run-code", ["--filename", costsChangesJourney]);
  for (const problem of costs.problems)
    process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    costs.status === "passed",
    "the Costs page: a change during a refused save shows after it, and the newest read wins",
  );
  return costs;
}

/** The languages of the Portal (Plan 101), on the demo. */
function checkLanguages() {
  mkdirSync(join(root, "output/portal-japanese"), { recursive: true });
  const languages = runCli("run-code", ["--filename", languageJourney]);
  for (const problem of languages.problems)
    process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    languages.status === "passed",
    "the languages: 日本語 in the account menu turns the shell, Today and Settings Japanese, stays after a reload, fits a phone and 320 px, and English turns it back",
  );
  // The sentences that the server words, on the Portal fixture.
  runCli("run-code", ["--filename", portalFixture]);
  runCli("goto", [`${portalUrl}/portal?p21_auth=1&p21_provider=1`]);
  const serverText = runCli("run-code", ["--filename", serverTextJourney]);
  for (const problem of serverText.problems)
    process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    serverText.status === "passed",
    "the server's sentences: Today shows a blocker and a waiting change of the home read, and a refused approval shows its control error, in Japanese for 日本語, and in English for English",
  );
  // The sentences that the server words, on the dev previews.
  const serverTextPreview = runCli("run-code", [
    "--filename",
    serverTextPreviewJourney,
  ]);
  for (const problem of serverTextPreview.problems)
    process.stdout.write(`  - ${problem}\n`);
  assertCheck(
    serverTextPreview.status === "passed",
    "the server's sentences on the previews: a capability name on Access, a failed chat turn, a refused bake and a device's activity show in Japanese for 日本語, and as the server sent them for English",
  );
  return { ...languages, serverText, serverTextPreview };
}

function checkPortalNavigation(workspace) {
  const result = runCli("run-code", ["--filename", portalNavigationJourney]);
  runCli("screenshot", [
    "--filename",
    join(artifactDir, "portal-navigation.png"),
  ]);
  assertCheck(
    result.signInReturn === "/portal/a-saved-link" &&
      result.signInFocused &&
      result.signInFits,
    "a saved link asks for the sign-in, comes back to the link and fits 320 px",
  );
  assertCheck(
    result.searchFocused && result.searchOpened && result.searchMovedFocus,
    "the page search opens a page by keyboard and returns focus on Escape",
  );
  assertCheck(
    result.backPath === workspace &&
      result.forwardPath === `${workspace}/orders` &&
      result.reloadPath === `${workspace}/orders` &&
      result.oneDocument,
    "Back, Forward and reload keep the page, with no document load between pages",
  );
  assertCheck(
    result.slowPageStaysAway,
    "a late answer of a page that the operator left does not bring it back",
  );
  assertCheck(
    result.switcherOrganisationsUnlinked && result.switchMovedFocus,
    "Today opens an order, and the workspace switch lists clickable workspaces under plain organisation headings",
  );
  assertCheck(
    result.accountFocusReturned,
    "Escape closes the account menu and returns the focus",
  );
  assertCheck(
    result.railNamed &&
      result.railStaysCollapsed &&
      result.longestMotionMs <= 20,
    "the browser keeps the collapsed rail with every name, and reduced motion moves nothing",
  );
  assertCheck(
    result.slackReasonHidden && result.slackConnected,
    "one sign-in repairs the Slack connection, and no provider code shows",
  );
  return result;
}

/** The browser CLI VM cannot import modules, so it receives the built journey. */
function accountSetupBrowserCommand() {
  execFileSync(
    "pnpm",
    [
      "--filter",
      "@kiji-kinetics/platform",
      "exec",
      "esbuild",
      join(
        root,
        "scripts/frontend-foundation/portal-account-setup-journey.mjs",
      ),
      "--bundle",
      "--platform=browser",
      "--format=iife",
      "--global-name=PantrySetupJourney",
      `--outfile=${accountSetupBundle}`,
    ],
    { cwd: root, stdio: "inherit" },
  );
  return `async function accountSetupJourney(page) {
    ${readFileSync(accountSetupBundle, "utf8")}
    return PantrySetupJourney.runAccountSetupJourney(page, ${JSON.stringify({ portalUrl, artifactDir })});
  }`;
}

function runCli(command, args = []) {
  return runBrowserCli(
    { root, session, env: cliEnv, artifactDir, timeoutMs: 300000 },
    command,
    args,
  );
}

async function assertTargetAvailable(url, label, startCommand) {
  try {
    const response = await fetch(url, { redirect: "manual" });
    if (response.status >= 200 && response.status < 400) return;
    throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    throw new Error(
      `${label} unavailable at ${url}; start it with ${startCommand}. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function assertCheck(condition, message) {
  if (!condition) throw new Error(message);
  process.stdout.write(`PASS ${message}\n`);
}

function cafeMenuItems() {
  return [
    "Sesame latte",
    "Sesame cookie",
    "Sesame financier",
    "Ginger milk tea",
    "Ginger cookie",
    "Ginger financier",
    "Taro milk tea",
    "Taro cookie",
    "Taro financier",
    "Matcha tea",
    "Matcha cookie",
    "Matcha financier",
  ];
}

function closeBrowser() {
  try {
    runCli("close");
  } catch {
    // The browser may not have opened when a prerequisite failed.
  }
}

await main();
