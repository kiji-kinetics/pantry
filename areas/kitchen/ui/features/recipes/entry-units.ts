import { isRecord } from "@kiji-kinetics/std";
import type { CostUnit } from "@kiji-kinetics/kitchen-control-api";
import { COST_UNIT_NAMES } from "../costs/costs-messages";
import type { EntryUnits } from "./recipe-draft";

/*
 * The entry unit of each recipe line, kept on this device. The engine keeps a
 * quantity in the base unit of its item, so the choice between g and kg is
 * how a person reads the sheet, not a part of the recipe.
 */

function storageKey(organisationId: string): string {
  return `pantry:recipe-entry-units:${organisationId}`;
}

function isCostUnit(value: unknown): value is CostUnit {
  return typeof value === "string" && value in COST_UNIT_NAMES.en;
}

export function readEntryUnits(organisationId: string): EntryUnits {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey(organisationId)) ?? "{}",
    );
    if (!isRecord(stored)) return {};
    const units: Record<string, CostUnit> = {};
    for (const [key, unit] of Object.entries(stored))
      if (isCostUnit(unit)) units[key] = unit;
    return units;
  } catch {
    return {};
  }
}

/** Keeps the choices; a browser that refuses storage keeps them for the visit. */
export function writeEntryUnits(
  organisationId: string,
  units: EntryUnits,
): void {
  try {
    localStorage.setItem(storageKey(organisationId), JSON.stringify(units));
  } catch {
    // The choice still holds until the page closes.
  }
}
