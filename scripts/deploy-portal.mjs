#!/usr/bin/env node
// Fast production deploy for Portal UI and Platform Worker changes when
// Cloudflare Containers and side Workers did not change. A change of the shop
// gateway source needs `bash services/shop-gateway/build.sh` first: the deploy
// refuses gateway builds whose record names other source.
// Keeps every production release guard (release source, target identity,
// origin checks, shop gateway pack and source check, Kitchen physics bundle
// check, remote D1 schema check and no automatic resource creation) and skips
// Docker container builds via Wrangler's `--containers-rollout=none`.
//
// Usage: node scripts/deploy-portal.mjs [--dry-run]
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  readWorkerEnvironment,
  requireReleaseTarget,
  validateWorkerOrigins,
} from "./worker-environment.mjs";
import { checkReleaseSource } from "./release-stamp.mjs";
import { requireGatewayBuilds } from "../services/shop-gateway/check-pack.mjs";
import { ensureShopGatewayBinaries } from "../services/shop-gateway/reuse-deployed.mjs";
import { requirePhysicsBundles } from "./check-physics-dist.mjs";

const root = resolve(import.meta.dirname, "..");

/** Parses CLI arguments for the Portal-only fast deploy. */
export function parseDeployPortalArgs(argv) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  let dryRun = false;
  for (const argument of args) {
    if (argument === "--dry-run") {
      dryRun = true;
      continue;
    }
    throw new Error(
      `Unsupported deploy:portal option: ${argument}. Only --dry-run is accepted.`,
    );
  }
  return { dryRun };
}

/** Builds the ordered command steps executed by deploy:portal. */
export function portalDeployCommands({ dryRun }) {
  return [
    {
      label: "build @kiji-kinetics/async-control",
      command: "pnpm",
      args: ["--filter", "@kiji-kinetics/async-control", "build"],
    },
    {
      label: "build @kiji-kinetics/contracts media",
      command: "pnpm",
      args: ["--filter", "@kiji-kinetics/contracts", "media:build"],
    },
    {
      label: "build @kiji-kinetics/portal",
      command: "pnpm",
      args: ["--filter", "@kiji-kinetics/portal", "build"],
    },
    {
      label: "check production D1 schema",
      command: process.execPath,
      args: [
        resolve(root, "scripts/run-worker.mjs"),
        "platform",
        "schema",
        "production",
      ],
    },
    {
      label: dryRun
        ? "dry-run platform deploy (--containers-rollout=none)"
        : "deploy platform Worker and Portal assets (--containers-rollout=none)",
      command: process.execPath,
      args: [
        resolve(root, "scripts/run-worker.mjs"),
        "platform",
        "deploy",
        "production",
        "--containers-rollout=none",
        ...(dryRun ? ["--dry-run"] : []),
      ],
    },
  ];
}

function runStep({ label, command, args }) {
  console.log(`\n==> ${label}`);
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Step failed (${result.status ?? 1}): ${label}`);
  }
}

async function main(argv) {
  const { dryRun } = parseDeployPortalArgs(argv);
  const config = readWorkerEnvironment("platform", "production");
  validateWorkerOrigins("platform", "production", config);
  requireReleaseTarget(config);
  // The upload reads the source again. This first read stops a refused
  // release before the builds, which take minutes.
  checkReleaseSource({ label: config.name, refuse: !dryRun });

  const origin = config.vars.PANTRY_PUBLIC_ORIGIN;
  console.log(
    `Portal-only fast deploy -> ${config.name} (${origin})${dryRun ? " [dry-run]" : ""}`,
  );
  console.log(
    "Skipping unchanged Docker container builds (--containers-rollout=none) and side Workers.",
  );
  console.log(
    "If containers or side Workers changed, run `pnpm --filter @kiji-kinetics/platform run deploy`.",
  );

  const [buildAsync, buildContracts, buildPortal, checkSchema, deployPlatform] =
    portalDeployCommands({ dryRun });

  runStep(buildAsync);
  runStep(buildContracts);

  console.log("\n==> prepare shop-gateway binaries");
  const gateway = await ensureShopGatewayBinaries({
    distDirectory: resolve(root, "services/shop-gateway/dist"),
    origin,
  });
  console.log(
    gateway.source === "local"
      ? `Reusing the local shop-gateway builds of gateway source ${gateway.sourceDigest.slice(0, 12)} (${gateway.targets.join(", ")}).`
      : `Reusing the verified production shop-gateway builds of gateway source ${gateway.sourceDigest.slice(0, 12)} from ${gateway.origin} (${gateway.targets.join(", ")}).`,
  );

  runStep(buildPortal);

  console.log("\n==> verify Portal upload guards");
  const portalDist = resolve(root, "apps/portal/dist");
  requireGatewayBuilds(resolve(portalDist, "shop-gateway"));
  await requirePhysicsBundles(portalDist);
  console.log(
    "ok      shop-gateway pack, its gateway source and Kitchen physics bundles verified",
  );

  runStep(checkSchema);
  runStep(deployPlatform);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main(process.argv.slice(2));
}
