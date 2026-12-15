import React from "react";
import { X } from "lucide-react";
import {
  DateField,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  Select,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  dayWords,
  defaultTaxOf,
  taxShown,
  type SetUpBooks,
} from "./books-format";
import {
  DEFAULT_TAX,
  NO_SUB_ACCOUNT,
  accountName,
  type DraftLine,
  type LineAccount,
} from "./entry-draft";

/*
 * The cells of a typed line in a Books sheet: the journal's new entry and
 * entry in edit, and the opening balances of the setup. Each cell is a
 * `.sheet-cell` of the shared `SheetGrid`, so the keys of a spreadsheet move
 * between them.
 */

/** Whole digits with their thousands apart; other text stays as it is. */
function groupedAmount(text: string): string {
  const digits = text.replace(/[,\s]/gu, "");
  return /^[0-9]{4,13}$/u.test(digits)
    ? Number(digits).toLocaleString(portalLocale())
    : text;
}

/** A field that fills its cell: a memo or an amount. */
export function SheetInputCell(
  props: Readonly<{
    row: number;
    column: string;
    label: string;
    value: string;
    disabled: boolean;
    numeric?: boolean;
    invalid?: boolean;
    placeholder?: string;
    maxLength?: number;
    onChange: (value: string) => void;
  }>,
): React.ReactNode {
  // An amount shows with its thousands apart, and as it was typed in edit.
  const [editing, setEditing] = React.useState(false);
  const shown =
    props.numeric === true && !editing
      ? groupedAmount(props.value)
      : props.value;
  return (
    <div
      className={`sheet-cell${props.numeric === true ? "" : " is-align-start"}`}
      onMouseDown={handleSheetCellMouseDown}
    >
      <input
        className={`sheet-cell-field${props.numeric === true ? " is-number" : ""}`}
        type="text"
        inputMode={props.numeric === true ? "numeric" : undefined}
        data-sheet-row={props.row}
        data-sheet-col={props.column}
        aria-label={props.label}
        aria-invalid={props.invalid === true ? true : undefined}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        value={shown}
        disabled={props.disabled}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => props.onChange(event.target.value)}
        onKeyDown={(event) =>
          handleSheetKeyDown(event, props.row, props.column)
        }
      />
    </div>
  );
}

/** The book date of an entry: the day in words, and a calendar to choose it. */
export function SheetDateCell(
  props: Readonly<{
    row: number;
    column: string;
    label: string;
    value: string;
    disabled: boolean;
    onChange: (value: string) => void;
  }>,
): React.ReactNode {
  const { row, column } = props;
  return (
    <div
      className="sheet-cell is-select"
      onMouseDown={handleSheetCellMouseDown}
    >
      <DateField
        className="sheet-cell-select books-date"
        label={props.label}
        value={props.value}
        disabled={props.disabled}
        format={dayWords}
        onChange={props.onChange}
        trigger={{
          "data-sheet-row": row,
          "data-sheet-col": column,
          onKeyDown: (event) => {
            handleSheetKeyDown(event, row, column);
            if (event.defaultPrevented) event.preventBaseUIHandler();
          },
        }}
      />
    </div>
  );
}

/**
 * The account of a line and, when the account has them, its sub-account.
 * `subAccountName` asks for the name of a sub-account that does not exist
 * yet, such as the bank of an opening balance: the line keeps the typed name
 * in `subAccountCode` until its form turns it into a code.
 */
export function LineAccountCell(
  props: Readonly<{
    row: number;
    accounts: readonly LineAccount[];
    line: DraftLine;
    disabled: boolean;
    subAccountName?: Readonly<{ label: string; placeholder: string }>;
    onChange: (patch: Partial<DraftLine>) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).lines;
  const { row, line } = props;
  const account = props.accounts.find((each) => each.code === line.accountCode);
  const subAccounts = account?.subAccounts ?? [];
  const subItems = [
    { value: NO_SUB_ACCOUNT, label: text.none },
    ...subAccounts.map((sub) => ({ value: sub.code, label: accountName(sub) })),
  ];
  return (
    <div
      className="sheet-cell is-select books-account-cell"
      onMouseDown={handleSheetCellMouseDown}
    >
      <Select.Search
        variant="ghost"
        className="sheet-cell-select books-account-select"
        items={props.accounts.map((each) => ({
          value: each.code,
          label: accountName(each),
        }))}
        value={line.accountCode === "" ? null : line.accountCode}
        onValueChange={(code) =>
          props.onChange({
            accountCode: code,
            subAccountCode: NO_SUB_ACCOUNT,
            taxCategory: DEFAULT_TAX,
          })
        }
        placeholder={text.chooseAccount}
        searchPlaceholder={text.searchAccounts}
        emptyLabel={text.noAccount}
        disabled={props.disabled}
        aria-label={text.account}
        cell={{
          row,
          column: "account",
          onKeyDown: (event) => {
            handleSheetKeyDown(event, row, "account");
            if (event.defaultPrevented) event.preventBaseUIHandler();
          },
        }}
      />
      {props.subAccountName !== undefined ? (
        <input
          className="sheet-cell-field books-sub-name"
          type="text"
          data-sheet-row={row}
          data-sheet-col="sub"
          aria-label={props.subAccountName.label}
          placeholder={props.subAccountName.placeholder}
          maxLength={80}
          value={line.subAccountCode}
          disabled={props.disabled}
          onChange={(event) =>
            props.onChange({ subAccountCode: event.target.value })
          }
          onKeyDown={(event) => handleSheetKeyDown(event, row, "sub")}
        />
      ) : subAccounts.length === 0 ? null : (
        <Select.Root
          items={subItems}
          value={line.subAccountCode}
          disabled={props.disabled}
          onValueChange={(code) =>
            props.onChange({
              subAccountCode: typeof code === "string" ? code : NO_SUB_ACCOUNT,
              taxCategory: DEFAULT_TAX,
            })
          }
        >
          <Select.Trigger
            variant="ghost"
            className="sheet-cell-select books-sub-select"
            data-sheet-row={row}
            data-sheet-col="sub"
            aria-label={text.subAccount}
            onKeyDown={(event) => {
              handleSheetKeyDown(event, row, "sub");
              if (event.defaultPrevented) event.preventBaseUIHandler();
            }}
          >
            <Select.Value />
          </Select.Trigger>
          <Select.ItemsPopup items={subItems} />
        </Select.Root>
      )}
    </div>
  );
}

/**
 * The tax category of a line. The first choice is the default of its account,
 * so a line changes only when the person chooses another category, such as
 * 8% for food on a receipt.
 */
export function LineTaxCell(
  props: Readonly<{
    row: number;
    view: SetUpBooks;
    line: DraftLine;
    disabled: boolean;
    onChange: (patch: Partial<DraftLine>) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).lines;
  const { row, view, line } = props;
  const fallback = defaultTaxOf(view, line);
  const fallbackWords = fallback === undefined ? "" : taxShown(view, fallback);
  const items = [
    {
      value: DEFAULT_TAX,
      label:
        line.accountCode === ""
          ? text.taxFromAccount
          : fallbackWords === ""
            ? text.noTax
            : text.taxOfAccount(fallbackWords),
    },
    ...view.taxCategories.map((each) => ({
      value: each.code,
      label: accountName(each),
    })),
  ];
  return (
    <div
      className="sheet-cell is-select"
      onMouseDown={handleSheetCellMouseDown}
    >
      <Select.Root
        items={items}
        value={line.taxCategory}
        disabled={props.disabled}
        onValueChange={(code) =>
          props.onChange({
            taxCategory: typeof code === "string" ? code : DEFAULT_TAX,
          })
        }
      >
        <Select.Trigger
          variant="ghost"
          className="sheet-cell-select books-tax-select"
          data-sheet-row={row}
          data-sheet-col="tax"
          aria-label={text.tax}
          onKeyDown={(event) => {
            handleSheetKeyDown(event, row, "tax");
            if (event.defaultPrevented) event.preventBaseUIHandler();
          }}
        >
          <Select.Value />
        </Select.Trigger>
        <Select.ItemsPopup items={items} />
      </Select.Root>
    </div>
  );
}

/** The two amount cells of a line: a line has a debit or a credit. */
export function LineAmountCell(
  props: Readonly<{
    row: number;
    side: "debit" | "credit";
    label: string;
    line: DraftLine;
    disabled: boolean;
    onChange: (patch: Partial<DraftLine>) => void;
  }>,
): React.ReactNode {
  const { line, side } = props;
  const other = side === "debit" ? "credit" : "debit";
  return (
    <SheetInputCell
      row={props.row}
      column={side}
      label={props.label}
      numeric
      value={line[side]}
      disabled={props.disabled}
      // A line has one side: an amount on this side clears the other.
      onChange={(value) =>
        props.onChange(
          value.trim() === ""
            ? { [side]: value }
            : { [side]: value, [other]: "" },
        )
      }
    />
  );
}

/** The button that removes a line, in the last cell of its row. */
export function RemoveLineCell(
  props: Readonly<{ disabled: boolean; onRemove: () => void }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).lines;
  return (
    <button
      type="button"
      className="books-remove-line"
      aria-label={text.remove}
      title={text.remove}
      disabled={props.disabled}
      onClick={props.onRemove}
    >
      <X size={14} aria-hidden="true" />
    </button>
  );
}
