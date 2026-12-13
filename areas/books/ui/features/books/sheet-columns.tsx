import type React from "react";
import { type CrmColumn, readonlySheetCell } from "@kiji-kinetics/ui/index";

import { money, type SetUpBooks } from "./books-format";

/*
 * The columns of the read-only grids of the Books workbook: a cell that the
 * arrow keys reach and that nobody types in.
 */

type ColumnLayout<Row> = Readonly<{
  width?: number;
  minWidth?: number;
  align?: "end";
  /** The key of a row: a cell keeps its key when the rows move. */
  keyOf?: (row: Row) => string;
}>;

/** A column whose cells show `content` of their row. */
export function sheetColumn<Row>(
  id: string,
  label: string,
  content: (row: Row) => React.ReactNode,
  layout: ColumnLayout<Row> = {},
): CrmColumn<Row> {
  return {
    id,
    label,
    kind: "display",
    ...(layout.width === undefined ? {} : { width: layout.width }),
    ...(layout.minWidth === undefined ? {} : { minWidth: layout.minWidth }),
    ...(layout.align === undefined ? {} : { align: layout.align }),
    render: (row, index) =>
      readonlySheetCell(
        index,
        id,
        label,
        content(row),
        layout.align ?? "start",
        layout.keyOf === undefined ? undefined : `${layout.keyOf(row)}:${id}`,
      ),
  };
}

/**
 * A column of amounts. An empty cell has no amount; a zero shows only in a
 * balance column.
 */
export function amountColumn<Row>(
  view: SetUpBooks,
  id: string,
  label: string,
  amount: (row: Row) => number | null,
  layout: ColumnLayout<Row> & Readonly<{ balance?: boolean }> = {},
): CrmColumn<Row> {
  const { balance = false, ...rest } = layout;
  return sheetColumn<Row>(
    id,
    label,
    (row) => {
      const value = amount(row);
      return value === null || (value === 0 && !balance)
        ? ""
        : money(view, value);
    },
    { width: 140, ...rest, align: "end" },
  );
}
