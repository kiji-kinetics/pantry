import React from "react";
import type {
  AddLedgerAccount,
  AddLedgerSubAccount,
  LedgerLineInput,
  LedgerSide,
} from "@kiji-kinetics/ledger-contracts";
import { Button, SegmentedChoice, SelectField } from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

import { BOOKS_MESSAGES } from "./books-messages";

/** One line as the person types it: the amount stays text until it posts. */
export type DraftLine = Readonly<{
  key: string;
  accountCode: string;
  subAccountCode: string;
  side: LedgerSide;
  amount: string;
}>;

/** An account that a line may name, with its sub-accounts. */
export type LineAccount = Pick<AddLedgerAccount, "code" | "nameJa" | "nameEn"> &
  Readonly<{
    subAccounts: readonly Pick<
      AddLedgerSubAccount,
      "code" | "nameJa" | "nameEn"
    >[];
  }>;

const NO_SUB_ACCOUNT = "";

export function newLine(accountCode: string, side: LedgerSide): DraftLine {
  return {
    key: crypto.randomUUID(),
    accountCode,
    subAccountCode: NO_SUB_ACCOUNT,
    side,
    amount: "",
  };
}

/** The whole yen of a typed amount, or null when it is not one. */
function amountOf(text: string): number | null {
  const digits = text.replace(/[,\s¥円]/gu, "");
  if (!/^[0-9]{1,13}$/u.test(digits)) return null;
  const value = Number(digits);
  return value > 0 ? value : null;
}

export function accountName(
  account: Pick<AddLedgerAccount, "nameJa" | "nameEn">,
): string {
  return portalLanguage() === "ja" ? account.nameJa : account.nameEn;
}

/**
 * The lines of an entry that can post: each line has an account and an
 * amount, and the debits equal the credits. Null when they cannot post.
 */
export function postableLines(
  lines: readonly DraftLine[],
): LedgerLineInput[] | null {
  const posted: LedgerLineInput[] = [];
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    const amount = amountOf(line.amount);
    if (amount === null || line.accountCode === "") return null;
    if (line.side === "debit") debit += amount;
    else credit += amount;
    posted.push({
      accountCode: line.accountCode,
      ...(line.subAccountCode === NO_SUB_ACCOUNT
        ? {}
        : { subAccountCode: line.subAccountCode }),
      side: line.side,
      amount,
    });
  }
  return debit > 0 && debit === credit ? posted : null;
}

/** The lines of one entry: an account, a side and an amount for each. */
export function LinesEditor(props: {
  readonly accounts: readonly LineAccount[];
  readonly lines: readonly DraftLine[];
  readonly currency: string;
  /** The label of the amount; an entry's amount is with tax. */
  readonly amountLabel?: string;
  readonly disabled: boolean;
  readonly onChange: (lines: readonly DraftLine[]) => void;
}): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.lines;
  const sideOptions = [
    { value: "debit" as const, label: messages.month.debit },
    { value: "credit" as const, label: messages.month.credit },
  ];
  const { lines, onChange } = props;
  const change = (key: string, patch: Partial<DraftLine>) =>
    onChange(
      lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  const sum = (side: LedgerSide) =>
    lines
      .filter((line) => line.side === side)
      .reduce((total, line) => total + (amountOf(line.amount) ?? 0), 0);
  const debit = sum("debit");
  const credit = sum("credit");
  const money = (value: number) => formatMoneyMinor(value, props.currency);
  const accountItems = [
    { value: "", label: text.chooseAccount },
    ...props.accounts.map((account) => ({
      value: account.code,
      label: accountName(account),
    })),
  ];
  return (
    <fieldset className="books-lines" disabled={props.disabled}>
      <legend>{text.label}</legend>
      {lines.map((line) => {
        const account = props.accounts.find(
          (each) => each.code === line.accountCode,
        );
        const subAccounts = account?.subAccounts ?? [];
        return (
          <div className="books-line" key={line.key}>
            <SelectField
              className="books-account"
              label={text.account}
              items={accountItems}
              value={line.accountCode}
              onChange={(value) =>
                change(line.key, {
                  accountCode: value ?? "",
                  subAccountCode: NO_SUB_ACCOUNT,
                })
              }
            />
            {subAccounts.length === 0 ? null : (
              <SelectField
                label={text.subAccount}
                items={[
                  { value: NO_SUB_ACCOUNT, label: text.none },
                  ...subAccounts.map((sub) => ({
                    value: sub.code,
                    label: accountName(sub),
                  })),
                ]}
                value={line.subAccountCode}
                onChange={(value) =>
                  change(line.key, { subAccountCode: value ?? NO_SUB_ACCOUNT })
                }
              />
            )}
            <SegmentedChoice
              label={text.side}
              size="sm"
              options={sideOptions}
              value={line.side}
              onChange={(side) => change(line.key, { side })}
            />
            <label className="books-amount">
              {props.amountLabel ?? text.amount}
              <input
                inputMode="numeric"
                value={line.amount}
                onChange={(event) =>
                  change(line.key, { amount: event.target.value })
                }
              />
            </label>
            {lines.length <= 2 ? null : (
              <Button
                variant="link"
                onClick={() =>
                  onChange(lines.filter((each) => each.key !== line.key))
                }
              >
                {text.remove}
              </Button>
            )}
          </div>
        );
      })}
      <div className="books-lines-foot">
        <Button
          variant="secondary"
          onClick={() => onChange([...lines, newLine("", "debit")])}
        >
          {text.add}
        </Button>
        <p aria-live="polite">
          {text.totals(money(debit), money(credit))}{" "}
          {debit === credit && debit > 0
            ? text.balanced
            : debit === credit
              ? null
              : text.unbalanced(money(Math.abs(debit - credit)))}
        </p>
      </div>
    </fieldset>
  );
}
