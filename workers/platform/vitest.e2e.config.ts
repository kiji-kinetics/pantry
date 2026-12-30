import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL as NodeUrl } from "node:url";
import { builtinModules } from "node:module";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";
import { unstable_readConfig } from "wrangler";

import { browserRunAdapter } from "./tests/browser-run-adapter";
import { builtWorkerArtifact } from "./tests/built-worker-cache";
import { commerceFixtureWorkerArtifact } from "./tests/commerce-fixture-worker";
import { portalAssets } from "./tests/portal-assets";
import { shopGatewayAdapters } from "./tests/shop-gateway-adapters";
import { simulationContainerAdapters } from "./tests/simulation-container-adapters";
import { ShardByTime, laneFiles } from "./tests/e2e-shards";
import { writeJourneyArtifact } from "./tests/journey-artifacts";
import { modulePackPlugin, moduleRequest } from "./tests/module-pack";
import { streamingTails, traceTailWorkers } from "./tests/trace-tails";

const lane = laneFiles(process.env.PANTRY_E2E_LANE);

/**
 * The model of the paid route when a journey calls OpenRouter for real. On
 * 24 December 2026, Mistral 5 Flash held the facts in 8 of 10 page questions
 * for USD 0.08, and the default model of production in 9 for USD 0.91. A wrong
 * answer can be a fault of this model: ask the default model the same question
 * before you change a tool. Without a real key the paid route has its default
 * model, as in production.
 */
const LIVE_MODEL_BINDINGS: Readonly<Record<string, string>> =
  process.env.PANTRY_PI_ACCEPTANCE_API_KEY === undefined
    ? {}
    : {
        PANTRY_PLATFORM_PI_MODEL:
          process.env.PANTRY_PLATFORM_PI_MODEL ?? "mistralai/mistral-5-flash",
      };

const TEST_SECRET_BINDINGS = {
  GMAIL_OAUTH_CLIENT_SECRET: "gmail-e2e-secret",
  GOOGLE_OIDC_CLIENT_SECRET: "google-oidc-e2e-secret",
  OPENROUTER_API_KEY: "openrouter-e2e-key",
  TYPESAFE_API_KEY: "typesafe-pantry-e2e-key-0000000000",
  SESSION_TOKEN_SECRET: "session-token-e2e-secret",
  SLACK_CLIENT_ID: "slack-e2e-client",
  SLACK_CLIENT_SECRET: "slack-e2e-secret",
  SLACK_OAUTH_STATE_SECRET: "slack-oauth-state-e2e-secret",
  SLACK_SIGNING_SECRET: "slack-signing-e2e-secret",
  SQUARE_OAUTH_CLIENT_SECRET: "square-e2e-secret",
  // Pantry's own Stripe account (Plan 95 step 6): test-mode values.
  PANTRY_STRIPE_BILLING_SECRET_KEY: "sk_test_pantry_billing_e2e",
  PANTRY_STRIPE_BILLING_WEBHOOK_SECRET: "whsec_pantrybillinge2e",
  ORGANISATION_ADMIN_TOKEN: "organisation-admin-e2e-token-000000000000",
  COMMERCE_SERVICE_TOKEN: "commerce-e2e-token",
  LEDGER_SERVICE_TOKEN: "ledger-e2e-operator-token",
  MARKET_SCRAPER_TOKEN: "market-scraper-e2e-token-0000000000000",
  PANTRY_FAULT_INJECTION_TOKEN: "fault-injection-e2e-token-0000000000000",
  WHATSAPP_APP_SECRET: "whatsapp-e2e-app-secret",
} as const;

const TEST_VALUE_BINDINGS = {
  // A job of the Kitchen simulation runs in short chunks here, so that a
  // journey sees a job between two chunks (Plan 107, Phase 4).
  KITCHEN_SIMULATION_CHUNK_MS: "400",
  GMAIL_OAUTH_CLIENT_ID: "gmail-e2e-client",
  GMAIL_PUBSUB_TOPIC: "projects/mail-e2e/topics/mail-e2e",
  GOOGLE_OIDC_CLIENT_ID: "google-oidc-e2e-client",
  PANTRY_DEPLOYMENT_PROFILE: "local",
  PANTRY_PUBLIC_ORIGIN: "https://localhost",
  PANTRY_STRIPE_BILLING_PRICE_ID: "price_pantryjeve2e",
  PANTRY_TEST_ORGANISATION_OWNERS: "Test-Owner@pantry.test, second@pantry.test",
  SQUARE_OAUTH_CLIENT_ID: "sandbox-sq0idb-e2e",
  SQUARE_OAUTH_ENVIRONMENT: "development",
  PANTRY_ORGANISATION_PLACEMENT_PROFILE: JSON.stringify({
    kind: "affinity",
    placementCellId: "e2e",
    locationHint: "wnam",
    databaseBinding: "DB",
    cells: [
      {
        kind: "affinity",
        placementCellId: "e2e-policy-snapshot",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-policy-activation",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-policy-kv",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-cleanup-live",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-cleanup-recovery",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-archive-cleanup",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-fork-admission",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-fork-preparation",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-fork-publication",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
      {
        kind: "affinity",
        placementCellId: "e2e-fork-failure",
        locationHint: "wnam",
        databaseBinding: "DB",
      },
    ],
  }),
  PANTRY_VAULT_ACTIVE_KEY_VERSION: "v1",
  SLACK_APP_ID: "A12345678",
  COMMERCE_BASE_URL: "http://commerce.test",
  SHOP_ORDER_PAGE_ORIGIN: "https://menu.test/{name}",
  WHATSAPP_APP_ID: "1000000000000001",
  WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: "3000000000000003",
} as const;

export default defineConfig({
  plugins: [cloudflareTest(cloudflareOptions), modulePackPlugin()],
  ssr: {
    resolve: {
      // Native journeys must select the same package exports as Wrangler.
      conditions: [
        "workerd",
        "worker",
        "module",
        "browser",
        "development|production",
      ],
    },
  },
  test: {
    // A CI lane runs the robot journeys or the others (tests/e2e-shards.ts).
    include: lane.include,
    exclude: [...configDefaults.exclude, ...lane.exclude],
    // In this order: the module pack serves the imports of the second file.
    setupFiles: ["./tests/e2e/module-pack-client.ts", "./tests/e2e/setup.ts"],
    sequence: { setupFiles: "list", sequencer: ShardByTime },
    // CI names the start of each file and test, so a stalled shard shows
    // what waits (tests/e2e-start-reporter.ts).
    reporters:
      process.env.CI === undefined
        ? ["default"]
        : ["default", "./tests/e2e-start-reporter.ts"],
    fileParallelism: false,
    retry: 0,
    onUnhandledError: isNotLateCall,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["@earendil-works/pi-durable"],
          rolldownOptions: {
            external: [...builtinModules, /^node:/u],
          },
        },
      },
    },
  },
});

/** The calls to the runner that a file can still have open when it ends. */
const LATE_CALLS = ["resolve", "onUserConsoleLog"];

/**
 * False for the error that Vitest reports when work goes on after the last
 * test of a file, and the environment closes during its call: a module that
 * loads late, or the log lines of a turn that closes after its answer showed.
 * The file's assertions are over by then. Edge shard 3 ended red on each of
 * them with every test passed (runs 46692035601 and 51553362835). Every other
 * unhandled error still fails the run.
 */
function isNotLateCall(error: { name?: string; message?: string }) {
  return !(
    error.name === "EnvironmentTeardownError" &&
    LATE_CALLS.some((call) =>
      error.message?.endsWith(`Closing rpc while "${call}" was pending`),
    )
  );
}

/** The cells of the fixture profile, each bound to a regional database. */
function regionalFixtureCells(): readonly Record<string, unknown>[] {
  const profile = JSON.parse(
    TEST_VALUE_BINDINGS.PANTRY_ORGANISATION_PLACEMENT_PROFILE,
  ) as Record<string, unknown> & { cells: Record<string, unknown>[] };
  const { cells, ...root } = profile;
  return [root, ...cells].map((cell) => ({
    ...cell,
    databaseBinding: "ORGANISATION_DB_WNAM",
  }));
}

async function cloudflareOptions() {
  // Global records and each Organisation's records live in two databases, as
  // in production.
  const migrations = await readD1Migrations(
    fileURLToPath(new NodeUrl("./migrations-global", import.meta.url)),
  );
  const regionalMigrations = await readD1Migrations(
    fileURLToPath(new NodeUrl("./migrations-regional", import.meta.url)),
  );
  return {
    remoteBindings: false,
    wrangler: {
      configPath: fileURLToPath(
        new NodeUrl("./tests/e2e/wrangler.jsonc", import.meta.url),
      ),
    },
    miniflare: {
      durableObjects: {
        CODE_MODE_SANDBOX: {
          className: "CodeModeSandbox",
          scriptName: CODE_MODE_SANDBOX_WORKER,
        },
      },
      workers: [
        codeModeSandboxWorker(),
        modelExitWorker(),
        commerceFixtureWorker(),
        ledgerWorker(),
        ...traceTailWorkers(Object.values(TRACED_SERVICES)),
      ],
      ...streamingTails(TRACED_SERVICES.platform),
      bindings: {
        ...TEST_SECRET_BINDINGS,
        OPENROUTER_API_KEY:
          process.env.PANTRY_PI_ACCEPTANCE_API_KEY ??
          TEST_SECRET_BINDINGS.OPENROUTER_API_KEY,
        ...LIVE_MODEL_BINDINGS,
        ...TEST_VALUE_BINDINGS,
        TEST_MIGRATIONS: migrations,
        TEST_REGIONAL_MIGRATIONS: regionalMigrations,
        TEST_PRODUCTION_CRONS: productionCrons(),
        TEST_PAGE_QUESTIONS: process.env.PANTRY_PAGE_QUESTIONS ?? "",
        TEST_CHANGE_REQUESTS: process.env.PANTRY_CHANGE_REQUESTS ?? "",
        TEST_LIVE_BUDGET_USD: process.env.PANTRY_LIVE_BUDGET_USD ?? "1",
        TEST_WEEKEND_RUNS: process.env.PANTRY_WEEKEND_RUNS ?? "20",
        PANTRY_ORGANISATION_PLACEMENT_PROFILE: JSON.stringify({
          kind: "affinity",
          placementCellId: "regional-wnam",
          locationHint: "wnam",
          databaseBinding: "ORGANISATION_DB_WNAM",
          cells: [
            {
              kind: "affinity",
              placementCellId: "regional-apac",
              locationHint: "apac",
              databaseBinding: "ORGANISATION_DB_APAC",
            },
            // The fixtures name the cells of the value bindings profile;
            // here each of them keeps its data in the WNAM database.
            ...regionalFixtureCells(),
          ],
        }),
      },
      serviceBindings: {
        COMMERCE: { name: COMMERCE_FIXTURE_WORKER },
        LEDGER: { name: LEDGER_WORKER },
        MODEL_EXIT: { name: MODEL_EXIT_WORKER },
        // The E2E runtime cannot run the ChatGPT exit container (Plan 75); an
        // entrypoint of the runner runs its steps instead.
        CHATGPT_EXIT: { name: RUNNER_WORKER, entrypoint: "ChatGptExitNetwork" },
        VAULT_ONEPASSWORD: {
          name: RUNNER_WORKER,
          entrypoint: "OnePasswordNetwork",
        },
        // The Portal's build, as far as the Worker reads it (CAFE-01).
        ASSETS: portalAssets,
        // The E2E runtime has no Quick Actions of Browser Run; an entrypoint
        // of the runner carries them to a local Chrome.
        BROWSER: { name: RUNNER_WORKER, entrypoint: "BrowserRunNetwork" },
        BROWSER_RUN_ADAPTER: browserRunAdapter,
        // The real shop gateway's printer and terminal adapters (Plan 90).
        SHOP_GATEWAY_ADAPTERS: shopGatewayAdapters,
        // The real job server of the Kitchen simulation container (Plan 107).
        SIMULATION_CONTAINER_ADAPTERS: simulationContainerAdapters,
        // The writer of a journey's artifact under output/.
        JOURNEY_ARTIFACTS: writeJourneyArtifact,
        // The modules of the Worker, kept for the next test file.
        MODULE_PACK: moduleRequest,
      },
    },
  };
}

/**
 * The cron triggers of the production Worker. The idle-cost journey runs
 * every one of them, so that a new trigger is measured without a test change.
 */
function productionCrons(): string[] {
  const config = unstable_readConfig({
    config: fileURLToPath(new NodeUrl("./wrangler.jsonc", import.meta.url)),
    env: "production",
  });
  return [...(config.triggers.crons ?? [])];
}

const COMMERCE_FIXTURE_WORKER = "commerce-fixture-e2e";

const TRACED_SERVICES = {
  platform: "pantry",
  codeModeSandbox: "pantry-code-sandbox",
  modelExit: "pantry-model-exit",
  commerce: "pantry-commerce",
  ledger: "pantry-ledger",
} as const;

/**
 * Commerce's built fixture Worker (Plan 76 phase 1). This test runtime never
 * imports Commerce source; the journeys seed it through its scenarios. The
 * deterministic Ed25519 key (32 bytes of 7) lets the delivery verifier run.
 */
function commerceFixtureWorker() {
  const artifact = commerceFixtureWorkerArtifact();
  const settings = JSON.parse(
    readFileSync(join(artifact, "fixture-worker.json"), "utf8"),
  ) as { compatibilityDate: string; compatibilityFlags: string[] };
  const signingKey = Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"),
    Buffer.alloc(32, 7),
  ]).toString("base64url");
  const files = readdirSync(artifact).filter(
    (file) => file.endsWith(".js") || file.endsWith(".wasm"),
  );
  return {
    name: COMMERCE_FIXTURE_WORKER,
    ...streamingTails(TRACED_SERVICES.commerce),
    modulesRoot: artifact,
    compatibilityDate: settings.compatibilityDate,
    compatibilityFlags: settings.compatibilityFlags,
    modules: ["worker.js", ...files.filter((file) => file !== "worker.js")].map(
      (file) => ({
        type: file.endsWith(".wasm")
          ? ("CompiledWasm" as const)
          : ("ESModule" as const),
        path: join(artifact, file),
      }),
    ),
    durableObjects: {
      COMMERCE_MERCHANT: {
        className: "CommerceFixtureMerchantDO",
        useSQLite: true,
      },
      COMMERCE_SHOP_NAME: {
        className: "CommerceShopNameDO",
        useSQLite: true,
      },
    },
    // Product photos live in R2, as in production.
    r2Buckets: ["BUCKET"],
    bindings: {
      PANTRY_DEPLOYMENT_PROFILE: "local",
      COMMERCE_SERVICE_TOKEN: TEST_SECRET_BINDINGS.COMMERCE_SERVICE_TOKEN,
      COMMERCE_BUYER_SESSION_SECRET: "bakery-e2e-buyer-secret-00000001",
      COMMERCE_SIGNING_KEY_ID: "key_bakery_e2e",
      COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64: signingKey,
      JAPAN_CARRIER_SIGNING_KEY: "bakery-e2e-shipping",
      // Commerce holds Pantry merchants' Square connections (Plan 80 step 4).
      SQUARE_OAUTH_CLIENT_ID: TEST_VALUE_BINDINGS.SQUARE_OAUTH_CLIENT_ID,
      SQUARE_OAUTH_CLIENT_SECRET:
        TEST_SECRET_BINDINGS.SQUARE_OAUTH_CLIENT_SECRET,
    },
    // Webhook posts to the platform's origin reach the platform Worker.
    outboundService: { name: RUNNER_WORKER, entrypoint: "CommerceNetwork" },
  };
}

const LEDGER_WORKER = "ledger-e2e";

/**
 * The ledger engine (Plan 110): its production Worker, built as a deployment
 * builds it. The journeys reach it only through the binding `LEDGER`.
 */
function ledgerWorker() {
  const artifact = builtWorkerArtifact({
    cacheName: "pantry-ledger-worker",
    sources: [
      "services/ledger/src",
      "services/ledger/scripts/build-worker.mjs",
      "services/ledger/wrangler.jsonc",
      "packages/ledger-contracts/src",
      "packages/ledger-client/src",
      "packages/contract-schema/src",
      "packages/std/src",
    ],
    script: "services/ledger/scripts/build-worker.mjs",
  });
  const settings = JSON.parse(
    readFileSync(join(artifact, "built-worker.json"), "utf8"),
  ) as { compatibilityDate: string; compatibilityFlags: string[] };
  const files = readdirSync(artifact).filter((file) => file.endsWith(".js"));
  return {
    name: LEDGER_WORKER,
    ...streamingTails(TRACED_SERVICES.ledger),
    modulesRoot: artifact,
    compatibilityDate: settings.compatibilityDate,
    compatibilityFlags: settings.compatibilityFlags,
    modules: ["worker.js", ...files.filter((file) => file !== "worker.js")].map(
      (file) => ({ type: "ESModule" as const, path: join(artifact, file) }),
    ),
    durableObjects: {
      LEDGER_BOOKS: { className: "LedgerBooksDO", useSQLite: true },
    },
    r2Buckets: ["BUCKET"],
    bindings: {
      LEDGER_SERVICE_TOKEN: TEST_SECRET_BINDINGS.LEDGER_SERVICE_TOKEN,
    },
  };
}

const CODE_MODE_SANDBOX_WORKER = "pantry-code-sandbox-e2e";

let sandboxWorker: ReturnType<typeof buildCodeModeSandboxWorker> | null = null;

/** The sandbox Worker of this Vitest process: one build serves every file. */
function codeModeSandboxWorker() {
  sandboxWorker ??= buildCodeModeSandboxWorker();
  return sandboxWorker;
}

/**
 * Builds the Code Mode sandbox Worker with Wrangler, as a deployment does, and
 * returns it as a second Worker of the test runtime. The platform Worker
 * reaches its class through a `script_name` binding, as in production.
 */
function buildCodeModeSandboxWorker() {
  return {
    name: CODE_MODE_SANDBOX_WORKER,
    ...streamingTails(TRACED_SERVICES.codeModeSandbox),
    compatibilityDate: "2026-07-07",
    ...buildWorkerModules(
      "wrangler.code-mode-sandbox.jsonc",
      "code-mode-sandbox",
    ),
    durableObjects: {
      SANDBOX: { className: "CodeModeSandbox", useSQLite: true },
    },
  };
}

const MODEL_EXIT_WORKER = "pantry-model-exit-e2e";
/**
 * The Worker that runs the test files. The Cloudflare Vitest plugin names it
 * after the Vitest project, and this project has no name.
 */
const RUNNER_WORKER = "vitest-plugin-runner-";

let exitWorker: ReturnType<typeof buildModelExitWorker> | null = null;

/** The model exit Worker of this Vitest process (Plan 73). */
function modelExitWorker() {
  exitWorker ??= buildModelExitWorker();
  return exitWorker;
}

/**
 * Builds the model exit Worker with Wrangler, as a deployment does. The
 * platform Worker reaches it through its `MODEL_EXIT` service binding, as in
 * production. Its outbound requests go to the `ModelExitNetwork` entrypoint
 * of the runner Worker, which sends them on through the test network with a
 * mark. A fake provider can then tell a request that left through it.
 */
function buildModelExitWorker() {
  return {
    name: MODEL_EXIT_WORKER,
    ...streamingTails(TRACED_SERVICES.modelExit),
    compatibilityDate: "2026-07-07",
    ...buildWorkerModules("wrangler.model-exit.jsonc", "model-exit"),
    bindings: { PANTRY_DEPLOYMENT_PROFILE: "local" },
    outboundService: { name: RUNNER_WORKER, entrypoint: "ModelExitNetwork" },
  };
}

/**
 * Builds a Worker of this package with Wrangler from its local profile.
 *
 * The build has a directory for each Vitest process. The runtime reads the
 * modules from that directory when it starts a test file, so two runs in one
 * checkout must not share it.
 */
function buildWorkerModules(config: string, label: string) {
  const root = fileURLToPath(new NodeUrl("./", import.meta.url));
  const directory = join(root, `.wrangler/${label}-e2e-${process.pid}`);
  rmSync(directory, { recursive: true, force: true });
  process.once(
    "exit",
    rmSync.bind(null, directory, { recursive: true, force: true }),
  );
  const built = spawnSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "deploy",
      "--config",
      config,
      "--env",
      "local",
      "--dry-run",
      "--outdir",
      directory,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" },
    },
  );
  if (built.status !== 0)
    throw new Error(`${label} Worker build failed: ${built.stderr}`);
  return {
    modulesRoot: directory,
    // The main module comes first.
    modules: readdirSync(directory)
      .sort(mainModuleFirst)
      .flatMap(workerModule.bind(null, directory)),
  };
}

function workerModule(
  directory: string,
  name: string,
): { type: "ESModule" | "CompiledWasm"; path: string }[] {
  const path = join(directory, name);
  if (name.endsWith(".js")) return [{ type: "ESModule", path }];
  if (name.endsWith(".wasm")) return [{ type: "CompiledWasm", path }];
  return [];
}

function mainModuleFirst(left: string, right: string) {
  return Number(right === "worker.js") - Number(left === "worker.js");
}
