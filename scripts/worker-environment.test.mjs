import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  PRODUCTION_ACCOUNT_ID,
  readWorkerEnvironment,
  requireLocalWorkerSecrets,
  validateContainersRolloutOption,
  validateWorkerOrigins,
  workerDeployArguments,
  wranglerEnvironment,
} from "./worker-environment.mjs";
import {
  parseDeployPortalArgs,
  portalDeployCommands,
} from "./deploy-portal.mjs";
import { GATEWAY_TARGETS } from "../services/shop-gateway/gateway-set.mjs";
import {
  ensureShopGatewayBinaries,
  parseGatewayDigests,
} from "../services/shop-gateway/reuse-deployed.mjs";

test("local startup requires its own secrets file; unavailable targets fail", function explicitTargets() {
  const directory = mkdtempSync(resolve(tmpdir(), "pantry-startup-"));
  try {
    const config = readWorkerEnvironment("platform", "local");
    assert.throws(
      requireLocalWorkerSecrets.bind(null, "platform", {
        ...config,
        configPath: resolve(directory, "wrangler.jsonc"),
      }),
      /required .dev.vars.local is missing/u,
    );
    assert.throws(
      readWorkerEnvironment.bind(null, "platform", "staging"),
      /Select local or production/u,
    );
    assert.throws(
      readWorkerEnvironment.bind(null, "platform", undefined),
      /Select local or production/u,
    );
    const production = readWorkerEnvironment("platform", "production");
    assert.throws(
      validateWorkerOrigins.bind(null, "platform", "production", {
        ...production,
        vars: {
          ...production.vars,
          PANTRY_OAUTH_CALLBACK_ORIGIN: "http://localhost:8787",
        },
      }),
      /PANTRY_OAUTH_CALLBACK_ORIGIN/u,
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("local platform startup does not require Slack configuration", function optionalSlack() {
  const directory = mkdtempSync(resolve(tmpdir(), "pantry-startup-"));
  try {
    writeFileSync(
      resolve(directory, ".dev.vars.local"),
      [
        "SESSION_TOKEN_SECRET=test-session-secret",
        "SLACK_OAUTH_STATE_SECRET=test-oauth-state-secret",
        "COMMERCE_SERVICE_TOKEN=test-service-token",
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    const config = readWorkerEnvironment("platform", "local");

    assert.doesNotThrow(
      requireLocalWorkerSecrets.bind(null, "platform", {
        ...config,
        configPath: resolve(directory, "wrangler.jsonc"),
      }),
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("containers rollout option is validated for deploy targets only", function containersRolloutGuards() {
  const platform = readWorkerEnvironment("platform", "production");
  const commerce = readWorkerEnvironment("commerce", "production");

  assert.deepEqual(workerDeployArguments("production"), [
    "deploy",
    "--env",
    "production",
    "--experimental-provision=false",
  ]);
  assert.deepEqual(
    workerDeployArguments("production", { containersRollout: "none" }),
    [
      "deploy",
      "--env",
      "production",
      "--experimental-provision=false",
      "--containers-rollout",
      "none",
    ],
  );
  assert.throws(
    workerDeployArguments.bind(null, "production", {
      containersRollout: "skip",
    }),
    /Invalid containers rollout mode/u,
  );

  assert.doesNotThrow(
    validateContainersRolloutOption.bind(null, "deploy", platform, [
      "--containers-rollout=none",
    ]),
  );
  assert.doesNotThrow(
    validateContainersRolloutOption.bind(null, "deploy", platform, [
      "--containers-rollout",
      "gradual",
    ]),
  );
  assert.throws(
    validateContainersRolloutOption.bind(null, "dev", platform, [
      "--containers-rollout=none",
    ]),
    /deployment option/u,
  );
  assert.throws(
    validateContainersRolloutOption.bind(null, "deploy", commerce, [
      "--containers-rollout=none",
    ]),
    /requires a Worker profile with containers/u,
  );
  assert.throws(
    validateContainersRolloutOption.bind(null, "deploy", platform, [
      "--containers-rollout",
    ]),
    /Invalid containers rollout mode/u,
  );
  assert.throws(
    validateContainersRolloutOption.bind(null, "deploy", platform, [
      "--containers-rollout=invalid",
    ]),
    /Invalid containers rollout mode/u,
  );
});

test("deploy:portal CLI parsing and command plan enforce container-skip and schema check", function deployPortalPlan() {
  assert.deepEqual(parseDeployPortalArgs([]), { dryRun: false });
  assert.deepEqual(parseDeployPortalArgs(["--dry-run"]), { dryRun: true });
  assert.deepEqual(parseDeployPortalArgs(["--", "--dry-run"]), {
    dryRun: true,
  });
  for (const forbidden of [
    ["--env", "local"],
    ["--config", "wrangler.jsonc"],
    ["--experimental-provision=true"],
    ["--unknown"],
  ]) {
    assert.throws(
      parseDeployPortalArgs.bind(null, forbidden),
      /Unsupported deploy:portal option/u,
    );
  }

  const live = portalDeployCommands({ dryRun: false });
  assert.equal(live.length, 5);
  assert.ok(
    live[3].args.includes("schema") && live[3].args.includes("production"),
  );
  assert.ok(live[4].args.includes("--containers-rollout=none"));
  assert.ok(!live[4].args.includes("--dry-run"));

  const dry = portalDeployCommands({ dryRun: true });
  assert.ok(dry[4].args.includes("--containers-rollout=none"));
  assert.ok(dry[4].args.includes("--dry-run"));
});

test("shop-gateway reuse takes only builds of this gateway source and verifies each SHA-256 digest", async function shopGatewayReuse() {
  const source = "a".repeat(64);
  const payloads = new Map(
    GATEWAY_TARGETS.map((target) => [
      target,
      Buffer.from(`binary-for-${target}`),
    ]),
  );
  const digests = Object.fromEntries(
    GATEWAY_TARGETS.map((target) => [
      target,
      createHash("sha256").update(payloads.get(target)).digest("hex"),
    ]),
  );
  const installScript = [
    `# Gateway source: ${source}`,
    ...GATEWAY_TARGETS.map(
      (target) => `  *) TARGET=${target}; WANT='${digests[target]}' ;;`,
    ),
  ].join("\n");

  assert.deepEqual(parseGatewayDigests(installScript), digests);
  assert.throws(
    parseGatewayDigests.bind(
      null,
      `TARGET=${GATEWAY_TARGETS[0]}; WANT='__DIGEST_${GATEWAY_TARGETS[0]}__'`,
    ),
    /lacks a valid SHA-256 digest/u,
  );

  const directory = mkdtempSync(resolve(tmpdir(), "pantry-gateway-reuse-"));
  try {
    // A single old target makes the whole set come from production.
    const partialTarget = GATEWAY_TARGETS[0];
    mkdirSync(join(directory, partialTarget), { recursive: true });
    writeFileSync(join(directory, partialTarget, "shop-gateway"), "stale");

    const requested = [];
    const mockFetch = async (url) => {
      requested.push(url);
      if (url.endsWith("/shop-gateway/install.sh")) {
        return new Response(installScript, { status: 200 });
      }
      const target = GATEWAY_TARGETS.find((item) =>
        url.endsWith(`/shop-gateway/${item}/shop-gateway`),
      );
      if (target) return new Response(payloads.get(target), { status: 200 });
      return new Response("not found", { status: 404 });
    };

    const fetched = await ensureShopGatewayBinaries({
      distDirectory: directory,
      origin: "https://pantry.example",
      source,
      fetchImpl: mockFetch,
    });
    assert.equal(fetched.from, "production");
    assert.match(fetched.local, /no local build for/u);
    assert.equal(requested.length, 4);
    for (const target of GATEWAY_TARGETS) {
      assert.deepEqual(
        readFileSync(join(directory, target, "shop-gateway")),
        payloads.get(target),
      );
    }

    // The set now carries the stamp of its source, so it is reused offline.
    const reused = await ensureShopGatewayBinaries({
      distDirectory: directory,
      origin: "https://pantry.example",
      source,
      fetchImpl: async () => {
        throw new Error("should not fetch when the local set is current");
      },
    });
    assert.equal(reused.from, "local");

    // A checkout of another gateway source refuses both the local set and
    // the production set, and leaves the local set as it was.
    await assert.rejects(
      ensureShopGatewayBinaries({
        distDirectory: directory,
        origin: "https://pantry.example",
        source: "b".repeat(64),
        fetchImpl: mockFetch,
      }),
      /No shop-gateway builds come from this gateway source \(bbbbbbbbbbbb\): the local builds come from gateway source aaaaaaaaaaaa, and https:\/\/pantry\.example serves builds of gateway source aaaaaaaaaaaa/u,
    );
    assert.deepEqual(
      readFileSync(join(directory, GATEWAY_TARGETS[1], "shop-gateway")),
      payloads.get(GATEWAY_TARGETS[1]),
    );

    // A binary that is not the one of its stamp is replaced.
    writeFileSync(join(directory, GATEWAY_TARGETS[2], "shop-gateway"), "old");
    const replaced = await ensureShopGatewayBinaries({
      distDirectory: directory,
      origin: "https://pantry.example",
      source,
      fetchImpl: mockFetch,
    });
    assert.equal(replaced.from, "production");
    assert.match(replaced.local, /is not the build that its stamp names/u);
    assert.deepEqual(
      readFileSync(join(directory, GATEWAY_TARGETS[2], "shop-gateway")),
      payloads.get(GATEWAY_TARGETS[2]),
    );

    // Corrupted download is refused without writing the target binary.
    const corruptDir = join(directory, "corrupt");
    await assert.rejects(
      ensureShopGatewayBinaries({
        distDirectory: corruptDir,
        origin: "https://pantry.example",
        source,
        fetchImpl: async (url) => {
          if (url.endsWith("/install.sh"))
            return new Response(installScript, { status: 200 });
          return new Response("tampered-bytes", { status: 200 });
        },
      }),
      /SHA-256 mismatch/u,
    );
    assert.equal(
      existsSync(join(corruptDir, GATEWAY_TARGETS[0], "shop-gateway")),
      false,
    );

    await assert.rejects(
      ensureShopGatewayBinaries({
        distDirectory: corruptDir,
        origin: "http://pantry.example",
        source,
        fetchImpl: mockFetch,
      }),
      /requires an HTTPS origin/u,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("wranglerEnvironment loads CLOUDFLARE_API_TOKEN from .env.local.kiji for production only", function productionTokenFromKijiEnv() {
  const directory = mkdtempSync(resolve(tmpdir(), "pantry-kiji-env-"));
  try {
    const kijiEnvPath = join(directory, ".env.local.kiji");
    writeFileSync(
      kijiEnvPath,
      `CLOUDFLARE_API_TOKEN=kiji-test-token\nCLOUDFLARE_ACCOUNT_ID=${PRODUCTION_ACCOUNT_ID}\n`,
    );

    const localEnv = wranglerEnvironment("local", { baseEnv: {}, kijiEnvPath });
    assert.equal(localEnv.CLOUDFLARE_API_TOKEN, undefined);
    assert.equal(localEnv.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV, "false");

    const prodEnv = wranglerEnvironment("production", {
      baseEnv: {},
      kijiEnvPath,
    });
    assert.equal(prodEnv.CLOUDFLARE_API_TOKEN, "kiji-test-token");
    assert.equal(prodEnv.CLOUDFLARE_ACCOUNT_ID, PRODUCTION_ACCOUNT_ID);
    assert.equal(prodEnv.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV, "false");

    // Explicit shell env takes precedence over .env.local.kiji.
    const overrideEnv = wranglerEnvironment("production", {
      baseEnv: { CLOUDFLARE_API_TOKEN: "shell-override" },
      kijiEnvPath,
    });
    assert.equal(overrideEnv.CLOUDFLARE_API_TOKEN, "shell-override");

    // Wrong CLOUDFLARE_ACCOUNT_ID in .env.local.kiji is refused.
    writeFileSync(
      kijiEnvPath,
      "CLOUDFLARE_API_TOKEN=wrong-acct-token\nCLOUDFLARE_ACCOUNT_ID=ba924da36f2ffc3839e8d323000b66b4\n",
    );
    assert.throws(
      () => wranglerEnvironment("production", { baseEnv: {}, kijiEnvPath }),
      /does not match production account/u,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
