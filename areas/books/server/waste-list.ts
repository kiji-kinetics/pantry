import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

import type { BooksCostBasis } from "./pack-labels";

export type BooksWasteRow = Readonly<{
  occurredAt: string;
  itemName: string;
  quantity: number;
  unit: string;
  reason: "waste" | "damage";
  costMinor: number | null;
  costBasis: BooksCostBasis | null;
  note: string;
}>;

export type BooksWasteListPort = (
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    from: string;
    to: string;
  }>,
) => Promise<Result<readonly BooksWasteRow[], "commerce_unavailable">>;

export const booksWasteList =
  definePort<BooksWasteListPort>("books_waste_list");
