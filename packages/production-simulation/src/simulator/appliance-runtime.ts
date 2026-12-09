import { isRecord } from "@kiji-kinetics/std";
import { checkpointBody } from "@kiji-kinetics/bakery-model/bakery-checkpoint";
import type {
  ApplianceRequest,
  ApplianceResult,
} from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import {
  BAKERY_APPLIANCE_BUILDS,
  BAKERY_BROWSER_BUNDLE,
} from "./browser-physics-asset.ts";

export type RuntimeFile = Readonly<{
  file: string;
  sha256: string;
  byteLength: number;
}>;
/**
 * A runtime bundle's descriptor (schema 2, Refactor 16 steps 11 & 8B):
 * the model index and one entry for each pack, keyed `pack:<name>`.
 */
export type ApplianceRuntimeBundle = Readonly<{
  id: string;
  schemaVersion: number;
  files: Readonly<
    { module: RuntimeFile; wasm: RuntimeFile } & Record<string, RuntimeFile>
  >;
}>;
export type ApplianceVisual = Readonly<{ url: string; sha256: string }>;
type Build = (typeof BAKERY_APPLIANCE_BUILDS)[number];

function matchesExecution(build: Build, execution: unknown): boolean {
  return (
    isRecord(execution) &&
    build.execution.backend === execution.backend &&
    build.execution.controllerSourceHash === execution.controllerSourceHash &&
    build.execution.controllerHash === execution.controllerHash &&
    build.execution.runtimeHash === execution.runtimeHash
  );
}

function findRetainedBuild(raw: unknown): Build | null {
  const checkpoint = checkpointBody(raw);
  if (checkpoint === null || !isRecord(checkpoint.execution))
    throw new Error("Invalid appliance checkpoint identity.");
  const execution = checkpoint.execution;
  for (const build of BAKERY_APPLIANCE_BUILDS) {
    if (
      build.appliance === checkpoint.appliance &&
      build.modelHash === checkpoint.model_hash &&
      matchesExecution(build, execution)
    )
      return build;
  }
  return null;
}

function retainedBuild(raw: unknown): Build {
  const build = findRetainedBuild(raw);
  if (build !== null) return build;
  throw new Error(
    "The exact runtime or visual for this saved appliance is no longer retained (only the current and previous releases are kept). Start a new rehearsal; the saved state was not changed.",
  );
}

/** Returns the retained runtime bundle for a request, or null when the save predates retained releases. */
export function findApplianceRuntime(
  request: ApplianceRequest,
): ApplianceRuntimeBundle | null {
  const raw: unknown = JSON.parse(request.file);
  if (!isRecord(raw) || !isRecord(raw.initial))
    throw new Error("Invalid appliance request.");
  if (raw.initial.kind === "fresh") return BAKERY_BROWSER_BUNDLE;
  if (raw.initial.kind !== "continue")
    throw new Error("Invalid appliance opening.");
  const checkpoint = checkpointBody(raw.initial.checkpoint);
  if (checkpoint === null) throw new Error("Invalid appliance checkpoint.");
  // Runtime identity is shared by all appliances. Rust still checks the selected model.
  for (const build of BAKERY_APPLIANCE_BUILDS) {
    if (matchesExecution(build, checkpoint.execution)) return build.bundle;
  }
  return null;
}

export function applianceRuntime(
  request: ApplianceRequest,
): ApplianceRuntimeBundle {
  const bundle = findApplianceRuntime(request);
  if (bundle !== null) return bundle;
  throw new Error(
    "The exact saved appliance runtime is no longer retained (only the current and previous releases are kept). Start a new rehearsal; the current run is unchanged.",
  );
}

/** Returns the retained visual for a saved recording, or null when the save predates retained releases. */
export function findApplianceVisual(
  result: ApplianceResult,
): ApplianceVisual | null {
  const raw: unknown = JSON.parse(result.file);
  if (!isRecord(raw)) throw new Error("Invalid appliance recording.");
  const build = findRetainedBuild(raw.continuation);
  if (build === null) return null;
  return {
    url: `/bakery-physics/visuals/${build.visual.file}`,
    sha256: build.visual.sha256,
  };
}

export function applianceVisual(result: ApplianceResult): ApplianceVisual {
  const raw: unknown = JSON.parse(result.file);
  if (!isRecord(raw)) throw new Error("Invalid appliance recording.");
  const build = retainedBuild(raw.continuation);
  return {
    url: `/bakery-physics/visuals/${build.visual.file}`,
    sha256: build.visual.sha256,
  };
}
