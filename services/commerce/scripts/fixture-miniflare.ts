import { spawnSync } from "node:child_process";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVICE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const FIXTURE_SERVICE_TOKEN = "commerce-workerd-service-token";
export const FIXTURE_NOW = "2026-08-14T10:00:00.000Z";

type FixtureMiniflare = Readonly<{
  origin: string;
  dispatchFetch: (url: string, init?: RequestInit) => Promise<Response>;
  dispose: () => Promise<void>;
}>;

export function buildFixtureWorker(outdir: string): void {
  const built = spawnSync(
    process.execPath,
    [join(SERVICE, "scripts/build-fixture-worker.mjs"), outdir],
    { cwd: SERVICE, encoding: "utf8" },
  );
  if (built.status !== 0)
    throw new Error(
      `Fixture Worker build failed: ${built.stdout}${built.stderr}`,
    );
}

export function fixtureSigningKey(): KeyObject {
  return generateKeyPairSync("ed25519").privateKey;
}

export async function startFixtureMiniflare(
  options: Readonly<{
    artifact: string;
    signingKey: KeyObject;
    persistDirectory?: string;
    merchantStorageKey?: string;
    variables?: Readonly<Record<string, string>>;
  }>,
): Promise<FixtureMiniflare> {
  const settings = JSON.parse(
    readFileSync(join(options.artifact, "fixture-worker.json"), "utf8"),
  ) as { compatibilityDate: string; compatibilityFlags: string[] };
  const wranglerRequire = createRequire(
    createRequire(`${SERVICE}/`).resolve("wrangler/package.json"),
  );
  const { Miniflare } = wranglerRequire("miniflare") as {
    Miniflare: new (options: Record<string, unknown>) => Readonly<{
      ready: Promise<URL>;
      dispatchFetch: (url: string, init?: RequestInit) => Promise<Response>;
      dispose: () => Promise<void>;
    }>;
  };
  const miniflare = new Miniflare({
    modules: true,
    scriptPath: join(options.artifact, "worker.js"),
    modulesRoot: options.artifact,
    compatibilityDate: settings.compatibilityDate,
    compatibilityFlags: settings.compatibilityFlags,
    durableObjects: {
      COMMERCE_MERCHANT: {
        className: "CommerceFixtureMerchantDO",
        useSQLite: true,
        ...(options.merchantStorageKey === undefined
          ? {}
          : { unsafeUniqueKey: options.merchantStorageKey }),
      },
    },
    ...(options.persistDirectory === undefined
      ? {}
      : { durableObjectsPersist: options.persistDirectory }),
    bindings: {
      PANTRY_DEPLOYMENT_PROFILE: "local",
      COMMERCE_SERVICE_TOKEN: FIXTURE_SERVICE_TOKEN,
      COMMERCE_BUYER_SESSION_SECRET:
        "commerce-workerd-buyer-session-secret-01",
      COMMERCE_SIGNING_KEY_ID: "key_commerce_workerd",
      COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64: options.signingKey
        .export({ format: "der", type: "pkcs8" })
        .toString("base64url"),
      JAPAN_CARRIER_SIGNING_KEY: "commerce-workerd-carrier-key",
      COMMERCE_FIXTURE_NOW: FIXTURE_NOW,
      ...options.variables,
    },
  });
  const origin = (await miniflare.ready).origin;
  return {
    origin,
    dispatchFetch: (url, init) => miniflare.dispatchFetch(url, init),
    dispose: () => miniflare.dispose(),
  };
}
