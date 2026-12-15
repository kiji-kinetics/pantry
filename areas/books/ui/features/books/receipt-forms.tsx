import React from "react";
import { FileUp } from "lucide-react";
import {
  BOOKS_RECEIPT_CONTENT_TYPES,
  type BooksBillLots,
  type BooksNoReceiptRequest,
  type BooksPaidBy,
  type BooksSupplierList,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  DateField,
  SegmentedChoice,
  SelectField,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { accountLabel, money, type SetUpBooks } from "./books-format";
import { accountName } from "./entry-draft";
import { readBillSuppliers } from "./requests";

/*
 * The forms of a receipt (Plan 110, phase 5): who paid, the file of a receipt
 * (the band of the Books page and the drawer of the Register share it), and
 * "No receipt" for an expense whose receipt is lost. Who paid names the
 * credit line of the entry; the server keeps the accounts.
 */

/** Who paid for an expense with no bill: the drawer, a card or the person. */
export const PAID_NOW = ["drawer", "card", "me"] as const;
export type PaidNow = (typeof PAID_NOW)[number];

/**
 * Who paid: from the drawer, with a card of the shop, or the person; or, in
 * the band of the Books page, a supplier's bill that the shop pays later.
 */
export function PaidByChoice<Value extends BooksPaidBy>(
  props: Readonly<{
    options: readonly Value[];
    value: Value | null;
    disabled: boolean;
    onChange: (value: Value) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).receipt;
  return (
    <div className="books-paid-by">
      <span className="books-field-label">{text.whoPaid}</span>
      <SegmentedChoice
        label={text.whoPaid}
        options={props.options.map((value) => ({
          value,
          label: text.paidBy[value],
        }))}
        value={props.value}
        disabled={props.disabled}
        onChange={props.onChange}
      />
      {props.value === null ? null : (
        <span className="books-muted">{text.paidByNote[props.value]}</span>
      )}
    </div>
  );
}

/** The limits that the page offers; the agent may have set another. */
const POST_LIMITS = [0, 5_000, 10_000] as const;

/**
 * The limit of D4: a receipt that a member adds posts by itself under it,
 * when its shop is in earlier entries and the member said who paid.
 */
export function ReceiptLimitChoice(
  props: Readonly<{
    view: SetUpBooks;
    disabled: boolean;
    onChange: (limit: number) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  const current = props.view.receiptPostLimit;
  const limits = [...new Set<number>([...POST_LIMITS, current])].sort(
    (a, b) => a - b,
  );
  return (
    <div className="books-paid-by">
      <span className="books-field-label">{text.postsByItself}</span>
      <SegmentedChoice
        label={text.postsByItself}
        size="sm"
        options={limits.map((limit) => ({
          value: String(limit),
          label:
            limit === 0
              ? text.limitNever
              : text.limitUnder(money(props.view, limit)),
        }))}
        value={String(current)}
        disabled={props.disabled}
        onChange={(value) => props.onChange(Number(value))}
      />
      <span className="books-muted">{text.limitNote}</span>
    </div>
  );
}

/**
 * The limit of D4 in one line of the receipt panel, with the way to change
 * it on the Settings sheet: the rule stays in view where it acts.
 */
export function ReceiptLimitNote(
  props: Readonly<{ view: SetUpBooks; openSettings: () => void }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  const limit = props.view.receiptPostLimit;
  return (
    <p className="books-muted books-limit-note">
      {limit === 0
        ? text.limitNoneNow
        : text.limitNow(money(props.view, limit))}{" "}
      <Button variant="link" onClick={props.openSettings}>
        {text.changeInSettings}
      </Button>
    </p>
  );
}

/** One file of a receipt: a photo or a PDF, chosen or dropped. */
export function ReceiptPicker(
  props: Readonly<{
    busy: boolean;
    /** What the person must do before they choose a file, or null. */
    waitsFor?: string | null;
    hint: string;
    choose: (file: File) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  const [over, setOver] = React.useState(false);
  const waitsFor = props.waitsFor ?? null;
  const closed = props.busy || waitsFor !== null;
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file !== undefined) props.choose(file);
  };
  return (
    <label
      className={`books-drop${over ? " is-over" : ""}${closed ? " is-busy" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!closed) pick(event.dataTransfer.files);
      }}
    >
      <input
        type="file"
        className="books-drop-input"
        accept={BOOKS_RECEIPT_CONTENT_TYPES.join(",")}
        disabled={closed}
        onChange={(event) => {
          pick(event.target.files);
          event.target.value = "";
        }}
      />
      <FileUp size={20} aria-hidden="true" />
      <b>{props.busy ? text.adding : (waitsFor ?? text.choose)}</b>
      <span className="books-muted">{props.hint}</span>
    </label>
  );
}

/** The amount that a person typed, in whole yen, or null. */
function amountOf(typed: string): number | null {
  const digits = typed.replace(/[^0-9]/gu, "");
  const amount = digits === "" ? 0 : Number(digits);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/**
 * "No receipt": the payee, the purpose, the amount, the expense account and
 * who paid. It posts with no document.
 */
export function NoReceiptForm(
  props: Readonly<{
    view: SetUpBooks;
    bookDate: string;
    busy: boolean;
    /**
     * A bank or card line that the expense pays (phase 7): its amount and
     * its date stay, and who paid is the line's account.
     */
    line?: Readonly<{ amount: number }>;
    submit: (request: BooksNoReceiptRequest) => void;
    back: () => void;
  }>,
): React.ReactNode {
  const line = props.line;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.receipt;
  const expenses = props.view.accounts
    .filter((account) => account.kind === "expense")
    .map((account) => ({
      value: account.code,
      label: accountLabel(props.view, account.code),
    }));
  const [bookDate, setBookDate] = React.useState(props.bookDate);
  const [payee, setPayee] = React.useState("");
  const [purpose, setPurpose] = React.useState("");
  const [amount, setAmount] = React.useState(
    line === undefined ? "" : String(line.amount),
  );
  const [cardCode, setCardCode] = React.useState<string | null>(null);
  const [accountCode, setAccountCode] = React.useState(
    expenses.find((each) => each.value === "supplies")?.value ??
      expenses[0]?.value ??
      "",
  );
  const [paidBy, setPaidBy] = React.useState<PaidNow>("drawer");
  const yen = amountOf(amount);
  const ready =
    bookDate !== "" &&
    payee.trim() !== "" &&
    purpose.trim() !== "" &&
    yen !== null &&
    accountCode !== "" &&
    (line !== undefined || !cardMissing(props.view, paidBy, cardCode));
  return (
    <form
      className="books-no-receipt"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || props.busy) return;
        props.submit({
          bookDate,
          payee: payee.trim(),
          purpose: purpose.trim(),
          amount: yen,
          accountCode,
          paidBy,
          ...(paidBy === "card" && cardCode !== null ? { cardCode } : {}),
        });
      }}
    >
      <p className="books-muted">{text.noReceiptDetail}</p>
      <div className="books-fields">
        <div className="books-labelled">
          <span className="books-field-label">{text.date}</span>
          <DateField
            label={text.date}
            value={bookDate}
            disabled={props.busy || line !== undefined}
            onChange={setBookDate}
          />
        </div>
        <label className="books-labelled">
          <span className="books-field-label">{text.payee}</span>
          <input
            className="books-field"
            value={payee}
            maxLength={120}
            placeholder={text.payeeHint}
            disabled={props.busy}
            onChange={(event) => setPayee(event.target.value)}
          />
        </label>
        <label className="books-labelled books-labelled-wide">
          <span className="books-field-label">{text.purpose}</span>
          <input
            className="books-field"
            value={purpose}
            maxLength={200}
            placeholder={text.purposeHint}
            disabled={props.busy}
            onChange={(event) => setPurpose(event.target.value)}
          />
        </label>
        <label className="books-labelled">
          <span className="books-field-label">{text.amount}</span>
          <input
            className="books-field books-amount-input"
            value={amount}
            inputMode="numeric"
            placeholder="¥"
            disabled={props.busy || line !== undefined}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <SelectField
          className="books-labelled"
          label={text.account}
          items={expenses}
          value={accountCode}
          onChange={(value) => setAccountCode(value ?? accountCode)}
        />
      </div>
      {line === undefined ? (
        <>
          <PaidByChoice
            options={PAID_NOW}
            value={paidBy}
            disabled={props.busy}
            onChange={setPaidBy}
          />
          {paidBy === "card" ? (
            <CardChoice
              view={props.view}
              value={cardCode}
              onChange={setCardCode}
            />
          ) : null}
        </>
      ) : null}
      <div className="books-band-actions">
        <Button type="submit" variant="primary" disabled={!ready || props.busy}>
          {props.busy ? text.posting : text.post}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={props.busy}
          onClick={props.back}
        >
          {text.haveReceipt}
        </Button>
      </div>
    </form>
  );
}

/** The cards of the shop: the sub-accounts of 未払金 with the role card. */
function shopCards(view: SetUpBooks) {
  return (
    view.accounts
      .find((account) => account.code === "other_payables")
      ?.subAccounts.filter((sub) => sub.role === "card") ?? []
  );
}

/**
 * Whether "card" still needs its card: a shop with two cards or more must
 * name one, or the books post 未払金 of no card, which no card statement
 * matches.
 */
export function cardMissing(
  view: SetUpBooks,
  paidBy: string | null,
  cardCode: string | null,
): boolean {
  return paidBy === "card" && cardCode === null && shopCards(view).length > 1;
}

/**
 * The card of the shop that paid, when the shop has more than one card
 * (sub-accounts of 未払金); with one card, the books take it.
 */
export function CardChoice(
  props: Readonly<{
    view: SetUpBooks;
    value: string | null;
    onChange: (cardCode: string) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).receipt;
  const cards = shopCards(props.view);
  if (cards.length < 2) return null;
  return (
    <SelectField
      className="books-labelled"
      label={text.card}
      items={cards.map((card) => ({
        value: card.code,
        label: accountName(card),
      }))}
      value={props.value ?? ""}
      onChange={(value) => {
        if (value !== null && value !== "") props.onChange(value);
      }}
    />
  );
}

/** The supplier of a bill on account, from the Supplier Directory. */
export function SupplierChoice(
  props: Readonly<{
    suppliers: BillSuppliers;
    value: string | null;
    disabled: boolean;
    onChange: (supplierId: string) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).receipt;
  const { suppliers } = props;
  if (suppliers.kind === "loading")
    return <p className="books-muted">{text.suppliersReading}</p>;
  if (suppliers.kind === "failed")
    return (
      <p className="error-text" role="alert">
        {text.suppliersFailed}
      </p>
    );
  if (suppliers.list.length === 0)
    return <p className="books-muted">{text.supplierNone}</p>;
  return (
    <SelectField
      className="books-labelled"
      label={text.supplier}
      items={suppliers.list.map((supplier) => ({
        value: supplier.supplierId,
        label:
          supplier.invoiceRegistrationNumber === null
            ? supplier.displayName
            : `${supplier.displayName} (${supplier.invoiceRegistrationNumber})`,
      }))}
      value={props.value ?? ""}
      onChange={(value) => {
        if (value !== null && value !== "") props.onChange(value);
      }}
    />
  );
}

/**
 * The lots of a bill's supplier with no invoice cost: the person gives each
 * lot that the bill pays for its part of the bill, and the confirm writes
 * the lot's invoice cost in Kitchen.
 */
export function BillLotsChoice(
  props: Readonly<{
    lots: BooksSupplierList["suppliers"][number]["lots"];
    parts: Readonly<Record<string, string>>;
    disabled: boolean;
    onChange: (lotId: string, part: string) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).receipt;
  if (props.lots.length === 0) return null;
  return (
    <fieldset className="books-bill-lots">
      <legend className="books-field-label">{text.lots}</legend>
      <p className="books-muted">{text.lotsNote}</p>
      {props.lots.map((lot) => {
        const name = `${lot.itemName} · ${lot.lotCode}`;
        return (
          <label key={lot.lotId} className="books-labelled">
            <span className="books-field-label">{name}</span>
            <input
              className="books-field books-amount-input"
              value={props.parts[lot.lotId] ?? ""}
              inputMode="numeric"
              placeholder="¥"
              aria-label={text.lotPart(name)}
              disabled={props.disabled}
              onChange={(event) =>
                props.onChange(lot.lotId, event.target.value)
              }
            />
          </label>
        );
      })}
    </fieldset>
  );
}

/** The lots with a part of the bill, as the confirm sends them; else null. */
export function billLotsOf(
  parts: Readonly<Record<string, string>>,
): BooksBillLots | undefined {
  const lots = Object.entries(parts).flatMap(([lotId, part]) => {
    const yen = amountOf(part);
    return yen === null ? [] : [{ lotId, invoiceTotalMinor: yen }];
  });
  return lots.length === 0 ? undefined : (lots as BooksBillLots);
}

/**
 * The suppliers of the shop with their open lots, read only while the band
 * needs them: the read goes to the stock of the shop.
 */
export type BillSuppliers =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; list: BooksSupplierList["suppliers"] }>;

export function useBillSuppliers(
  organisationId: string,
  enabled: boolean,
): BillSuppliers {
  const suppliers = useLatestRead(
    React.useCallback(
      async (signal: AbortSignal) =>
        enabled
          ? (await readBillSuppliers(organisationId, signal)).suppliers
          : null,
      [organisationId, enabled],
    ),
  );
  const read = suppliers.read;
  if (read.kind === "failed") return { kind: "failed" };
  return read.kind === "ready" && read.value !== null
    ? { kind: "ready", list: read.value }
    : { kind: "loading" };
}
