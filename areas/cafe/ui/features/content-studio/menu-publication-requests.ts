import { requestOperationOrAsk } from "@kiji-kinetics/control/portal/operation-client";
import type { MenuHours } from "@kiji-kinetics/control-api";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { isMenuLanguage, type MenuLanguage } from "@kiji-kinetics/std/language";

type Money = Readonly<{ amountMinor: number; currency: string }>;

export type PublishedOptionPrice = Readonly<{
  groupId: string;
  optionId: string;
  before: Money | null;
  after: Money;
}>;

export type MenuPublicationEnd =
  | Readonly<{ kind: "asked" }>
  | Readonly<{
      kind: "published";
      revision: number;
      entries: number;
      sourceTextCounts: Readonly<Partial<Record<MenuLanguage, number>>>;
      priceChanges: readonly PublishedOptionPrice[];
    }>;

export async function publishMenuDraft(
  organisationId: string,
  documentRevision: number,
  hours: MenuHours | null | undefined,
  idempotencyKey: string,
): Promise<MenuPublicationEnd> {
  const end = await requestOperationOrAsk(
    organisationId,
    "cafe_menu.publish",
    {
      documentRevision,
      hours:
        hours === undefined
          ? { kind: "keep" }
          : hours === null
            ? { kind: "always" }
            : {
                kind: "schedule",
                timeZone: hours.timeZone,
                slots: hours.slots,
              },
    },
    idempotencyKey,
  );
  if (end.kind === "asked") return end;
  const { revision, entries, sourceTexts, priceChanges } = end.outcome;
  if (
    !isNonNegativeInteger(revision) ||
    !isNonNegativeInteger(entries) ||
    !Array.isArray(sourceTexts) ||
    !Array.isArray(priceChanges)
  )
    throw new Error("The answer of the publication is not valid.");
  const sourceTextCounts: Partial<Record<MenuLanguage, number>> = {};
  for (const text of sourceTexts as readonly unknown[])
    if (
      isRecord(text) &&
      isMenuLanguage(text.language) &&
      isNonNegativeInteger(text.count)
    )
      sourceTextCounts[text.language] = text.count;
  return {
    kind: "published",
    revision,
    entries,
    sourceTextCounts,
    priceChanges: (priceChanges as readonly unknown[]).flatMap((change) => {
      if (
        !isRecord(change) ||
        typeof change.groupId !== "string" ||
        typeof change.optionId !== "string"
      )
        return [];
      const after = money(change.after);
      const before = change.before === null ? null : money(change.before);
      return after === null || (change.before !== null && before === null)
        ? []
        : [
            {
              groupId: change.groupId,
              optionId: change.optionId,
              before,
              after,
            },
          ];
    }),
  };
}

function money(value: unknown): Money | null {
  return isRecord(value) &&
    isNonNegativeInteger(value.amountMinor) &&
    typeof value.currency === "string"
    ? { amountMinor: value.amountMinor, currency: value.currency }
    : null;
}
