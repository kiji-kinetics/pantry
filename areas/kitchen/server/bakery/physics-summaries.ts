import {
  nativeOperationSummaryKey,
  parseNativeOperationSummary,
  type NativeOperationSummary,
  type NativeOperationSummaryProvenance,
  type NativeOperationSummaryStore,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import type { Sha256Hex } from "@kiji-kinetics/production-simulation";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { bakeryWorkflowPrefix } from "./workflow-revisions";

/**
 * Step 4 operation summaries persisted per Organisation for headless recorded
 * schedule runs (Refactor 16, step 10; Plan 107 provenance upgrade). Stored
 * under the existing `bakery-workflows/` purge root so Organisation erasure
 * removes them automatically with no recurring server work.
 */
const MAX_PHYSICS_SUMMARIES_PER_REQUEST = 64;
export const MAX_PHYSICS_SUMMARY_BODY_BYTES = 64 * 1024;

function summaryObjectKey(
  organisationId: OrganisationId,
  summaryKey: Sha256Hex,
): string {
  return `${bakeryWorkflowPrefix(organisationId)}physics-summaries/${summaryKey}`;
}

type StorePhysicsSummariesResult =
  | Readonly<{
      ok: true;
      stored: number;
      upgraded: number;
      existing: number;
    }>
  | Readonly<{ ok: false; message: string }>;

/**
 * Validates and stores Step 4 operation summaries in R2 with server-stamped
 * provenance. A browser upload (`browser_reported`) writes only when absent; a
 * container verification (`container_verified`) upgrades any prior
 * `browser_reported` entry.
 */
export async function storePhysicsSummaries(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  rawSummaries: readonly unknown[],
  provenance: NativeOperationSummaryProvenance = "browser_reported",
): Promise<StorePhysicsSummariesResult> {
  if (
    rawSummaries.length === 0 ||
    rawSummaries.length > MAX_PHYSICS_SUMMARIES_PER_REQUEST
  ) {
    return {
      ok: false,
      message: `Provide 1 to ${MAX_PHYSICS_SUMMARIES_PER_REQUEST} physics operation summaries.`,
    };
  }
  const unique = new Map<Sha256Hex, NativeOperationSummary>();
  for (const item of rawSummaries) {
    const parsed = parseNativeOperationSummary(item);
    if (parsed === null) {
      return { ok: false, message: "A physics operation summary is invalid." };
    }
    const expectedKey = await nativeOperationSummaryKey({
      modelHash: parsed.modelHash,
      controllerSourceHash: parsed.controllerSourceHash,
      skill: parsed.skill,
      parameters: parsed.parameters,
    });
    if (expectedKey !== parsed.key) {
      return {
        ok: false,
        message: "A physics operation summary key does not match its content.",
      };
    }
    // Provenance is always assigned by the trusted server route, never client input.
    unique.set(parsed.key, { ...parsed, provenance });
  }

  let stored = 0;
  let upgraded = 0;
  let existing = 0;
  for (const summary of unique.values()) {
    const objectKey = summaryObjectKey(organisationId, summary.key);
    if (provenance === "browser_reported") {
      const put = await env.ARCHIVE.put(objectKey, JSON.stringify(summary), {
        httpMetadata: { contentType: "application/json" },
        onlyIf: { etagDoesNotMatch: "*" },
      });
      if (put === null) existing += 1;
      else stored += 1;
      continue;
    }
    const priorObject = await env.ARCHIVE.get(objectKey);
    if (priorObject === null) {
      await env.ARCHIVE.put(objectKey, JSON.stringify(summary), {
        httpMetadata: { contentType: "application/json" },
      });
      stored += 1;
      continue;
    }
    let priorProvenance: NativeOperationSummaryProvenance = "browser_reported";
    try {
      const priorParsed = parseNativeOperationSummary(
        JSON.parse(await priorObject.text()),
      );
      priorProvenance = priorParsed?.provenance ?? "browser_reported";
    } catch {
      priorProvenance = "browser_reported";
    }
    if (priorProvenance === "container_verified") {
      existing += 1;
      continue;
    }
    await env.ARCHIVE.put(objectKey, JSON.stringify(summary), {
      httpMetadata: { contentType: "application/json" },
    });
    upgraded += 1;
  }
  return { ok: true, stored, upgraded, existing };
}

/**
 * Request-scoped R2 reader for stored operation summaries. Repeated lookups for
 * the same operation key inside one schedule run read R2 at most once.
 */
export function r2PhysicsSummaryStore(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  readObject?: (key: string) => Promise<R2ObjectBody | null>,
): NativeOperationSummaryStore {
  const cache = new Map<Sha256Hex, NativeOperationSummary | null>();
  const getObject = readObject ?? env.ARCHIVE.get.bind(env.ARCHIVE);

  return {
    async get(key) {
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const object = await getObject(summaryObjectKey(organisationId, key));
      if (object === null) {
        cache.set(key, null);
        return null;
      }
      try {
        const parsed = parseNativeOperationSummary(
          JSON.parse(await object.text()),
        );
        if (parsed === null || parsed.key !== key) {
          cache.set(key, null);
          return null;
        }
        const verifiedKey = await nativeOperationSummaryKey({
          modelHash: parsed.modelHash,
          controllerSourceHash: parsed.controllerSourceHash,
          skill: parsed.skill,
          parameters: parsed.parameters,
        });
        const value = verifiedKey === key ? parsed : null;
        cache.set(key, value);
        return value;
      } catch {
        cache.set(key, null);
        return null;
      }
    },
  };
}
