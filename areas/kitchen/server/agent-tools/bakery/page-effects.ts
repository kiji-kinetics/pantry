import {
  parseBakerySurfaceAttachment,
  verifyBakerySurfaceAttachment,
  type BakerySurfaceAttachmentV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import {
  COSTS_VIEW_COMMANDS,
  PASTRY_BENCH_VIEW_COMMANDS,
  PORTAL_NAVIGATION_COMMANDS,
  REGISTER_VIEW_COMMANDS,
  SCREEN_READ_COMMAND,
} from "@kiji-kinetics/control-api";
import {
  rebindBakerySurfaceRecovery,
  reconcileBakerySurfaceEffects,
  settleBakerySurfaceEffect,
} from "../../actors/bakery-surface-effect";
import type { SessionPageEffects } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import type { Result } from "@kiji-kinetics/kernel/result";
import { installedBakerySurfaceCommands } from "./surface";

function authorizedBakerySurfaceCommands(
  authority: HarnessTurnLease["requestAuthority"],
): readonly string[] {
  if (authority.kind !== "control") return [];
  if (authority.role === "admin" || authority.role === "owner") {
    return [
      ...installedBakerySurfaceCommands(),
      ...COSTS_VIEW_COMMANDS,
      ...PASTRY_BENCH_VIEW_COMMANDS,
      ...REGISTER_VIEW_COMMANDS,
      ...PORTAL_NAVIGATION_COMMANDS,
      SCREEN_READ_COMMAND,
    ];
  }
  if (authority.role === "operator") {
    return [
      ...REGISTER_VIEW_COMMANDS,
      ...PORTAL_NAVIGATION_COMMANDS,
      SCREEN_READ_COMMAND,
    ];
  }
  return [];
}

async function normalizeBakerySurfaceContext(
  raw: unknown,
): Promise<
  Result<BakerySurfaceAttachmentV1 | null, { readonly code: string }>
> {
  if (raw === null) return { ok: true, value: null };
  const parsed = parseBakerySurfaceAttachment(raw);
  if (
    parsed.kind === "invalid" ||
    !(await verifyBakerySurfaceAttachment(parsed.value))
  )
    return { ok: false, error: { code: "bakery_surface_context_invalid" } };
  return { ok: true, value: parsed.value };
}

export const KITCHEN_PAGE_EFFECTS: SessionPageEffects = {
  authorizedCommands: authorizedBakerySurfaceCommands,
  normalizeState: normalizeBakerySurfaceContext,
  settle: settleBakerySurfaceEffect,
  reconcile: reconcileBakerySurfaceEffects,
  rebindRecovery: rebindBakerySurfaceRecovery,
};
