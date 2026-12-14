// The waste list of the month pack (Plan 110 phase 4, `waste.csv`). The day
// close posts no entry for waste: the month-end stock sets the cost of sales.
// So the waste stays a record of the shop, and the pack lists it for the
// accountant. Kitchen owns the stock movements and their costs; the Worker
// wires its read to this port, so Books imports no Kitchen file.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

import type { BooksCostBasis } from "./pack-labels";

/** One `waste` or `damage` stock movement, with the cost that Pantry knows. */
export type BooksWasteRow = Readonly<{
  /** The instant of the movement, ISO 8601 in UTC. */
  occurredAt: string;
  itemName: string;
  /** The quantity in the base unit of the item. */
  quantity: number;
  /** The base unit code of the item ("gram", "kilogram", "milliliter", "liter", "each"). */
  unit: string;
  reason: "waste" | "damage";
  /** The cost in the minor unit of the shop currency, or null when unknown. */
  costMinor: number | null;
  /**
   * Where the cost comes from: the invoice of the lot, the standing pack
   * price of the item, the recipe cost of a finished good, or none.
   */
  costBasis: BooksCostBasis | null;
  /** The explanation of the movement, or "". */
  note: string;
}>;

export type BooksWasteListPort = (
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    /** The window `[from, to)` as ISO 8601 instants in UTC. */
    from: string;
    to: string;
  }>,
) => Promise<Result<readonly BooksWasteRow[], "commerce_unavailable">>;

export const booksWasteList =
  definePort<BooksWasteListPort>("books_waste_list");
