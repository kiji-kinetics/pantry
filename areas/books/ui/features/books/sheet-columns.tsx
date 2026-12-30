import type React from "react";
import { type CrmColumn, readonlySheetCell } from "@kiji-kinetics/ui/index";

import { money, type SetUpBooks } from "./books-format";

type ColumnLayout<Row> = Readonly<{
  width?: number;
  minWidth?: number;
  align?: "end";
  keyOf?: (row: Row) => string;
}>;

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
