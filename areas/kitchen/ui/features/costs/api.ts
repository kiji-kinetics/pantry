import type {
  CostUnit,
  CostsSheetSaved,
} from "@kiji-kinetics/kitchen-control-api";
import type { ControlMutationIntent } from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";

export type CostsMutation = (
  path: string,
  body: unknown,
  intent: ControlMutationIntent,
) => Promise<unknown>;

export function costsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/costs`;
}

export function costsError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Costs and margins are unavailable. Try again.";
}

/** The notice of a sheet save that saved some records before a refusal. */
export function partlySavedNotice(
  saved: CostsSheetSaved,
  reason: string,
): string {
  const parts: string[] = [];
  const prices = saved.offerIds.length;
  const packs = saved.inventoryItemIds.length;
  if (prices > 0) parts.push(`${prices} ${prices === 1 ? "price" : "prices"}`);
  if (packs > 0) {
    parts.push(`${packs} supplier ${packs === 1 ? "pack" : "packs"}`);
  }
  return `Saved ${parts.join(" and ")}. The other changes did not save: ${reason} Save again to send them.`;
}

export function formatCostQuantity(amount: number, unit: CostUnit): string {
  const rounded =
    Math.abs(amount) >= 100
      ? Math.round(amount * 10) / 10
      : Math.round(amount * 100) / 100;
  const label: Record<CostUnit, string> = {
    each: "ea",
    gram: "g",
    kilogram: "kg",
    milliliter: "ml",
    liter: "L",
  };
  return `${rounded.toLocaleString()} ${label[unit]}`;
}

export function compatibleUnitsForBase(baseUnit: CostUnit): readonly CostUnit[] {
  switch (baseUnit) {
    case "gram":
    case "kilogram":
      return ["gram", "kilogram"];
    case "milliliter":
    case "liter":
      return ["milliliter", "liter"];
    case "each":
      return ["each"];
  }
}

/** A Google Sheets action of the Costs page, as the control route takes it. */
export type CostsGoogleSheetsRequest =
  | Readonly<{ kind: "google_sheets_create" }>
  | Readonly<{
      kind: "google_sheets_link";
      spreadsheetIdOrUrl: string;
      pushNow: boolean;
      autoPushOnSave: boolean;
    }>
  | Readonly<{ kind: "google_sheets_push" }>
  | Readonly<{ kind: "google_sheets_pull" }>
  | Readonly<{ kind: "google_sheets_settings"; autoPushOnSave: boolean }>
  | Readonly<{ kind: "google_sheets_settings"; unlink: true }>;

/** Runs one Google Sheets action and gives the notice that the page shows. */
export async function runCostsGoogleSheetsAction(
  mutate: CostsMutation,
  organisationId: string,
  request: CostsGoogleSheetsRequest,
): Promise<string> {
  const result = await mutate(costsPath(organisationId), request, {
    kind: "prepared",
    idempotencyKey: crypto.randomUUID(),
  });
  switch (request.kind) {
    case "google_sheets_create":
      return "Created and linked a Google Sheet with live formulas.";
    case "google_sheets_link":
      return request.pushNow
        ? "Linked the Google Sheet and pushed the saved model."
        : "Linked the Google Sheet.";
    case "google_sheets_push":
      return "Pushed Costs & margins to the Google Sheet.";
    case "google_sheets_pull": {
      const count =
        isRecord(result) && typeof result.changedCount === "number"
          ? result.changedCount
          : 0;
      return count > 0
        ? `Pulled ${count} ${count === 1 ? "change" : "changes"} from the Google Sheet into the draft. Check them, then click Save changes.`
        : "The Google Sheet matches the saved model.";
    }
    case "google_sheets_settings":
      return "unlink" in request
        ? "Unlinked the Google Sheet. The file stays in Google Drive."
        : request.autoPushOnSave
          ? "Save changes now pushes to the Google Sheet."
          : "Save changes no longer pushes to the Google Sheet.";
  }
}

/** The notice of Save changes, with the result of its Google Sheet push. */
export function savedNotice(savedSummary: string, result: unknown): {
  notice: string;
  isError: boolean;
} {
  if (isRecord(result) && result.googleSheetPushed === true) {
    return { notice: `${savedSummary} Pushed to the Google Sheet.`, isError: false };
  }
  if (
    isRecord(result) &&
    typeof result.googleSheetSyncError === "string" &&
    result.googleSheetSyncError.length > 0
  ) {
    return {
      notice: `${savedSummary} The Google Sheet push failed: ${result.googleSheetSyncError}`,
      isError: true,
    };
  }
  return { notice: savedSummary, isError: false };
}
