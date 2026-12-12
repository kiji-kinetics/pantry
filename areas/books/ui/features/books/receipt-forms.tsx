import React from "react";
import { FileUp } from "lucide-react";
import {
  BOOKS_RECEIPT_CONTENT_TYPES,
  type BooksNoReceiptRequest,
  type BooksPaidBy,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  DateField,
  SegmentedChoice,
  SelectField,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { accountLabel, money, type SetUpBooks } from "./books-format";

/*
 * The forms of a receipt (Plan 110, phase 5): who paid, the file of a receipt
 * (the band of the Books page and the drawer of the Register share it), and
 * "No receipt" for an expense whose receipt is lost. Who paid names the
 * credit line of the entry; the server keeps the accounts.
 */

/** Who paid: from the drawer, with a card of the shop, or the person. */
export function PaidByChoice(
  props: Readonly<{
    value: BooksPaidBy | null;
    disabled: boolean;
    onChange: (value: BooksPaidBy) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).receipt;
  return (
    <div className="books-paid-by">
      <span className="books-field-label">{text.whoPaid}</span>
      <SegmentedChoice
        label={text.whoPaid}
        options={[
          { value: "drawer", label: text.paidBy.drawer },
          { value: "card", label: text.paidBy.card },
          { value: "me", label: text.paidBy.me },
        ]}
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

/** One file of a receipt: a photo or a PDF, chosen or dropped. */
export function ReceiptPicker(
  props: Readonly<{
    busy: boolean;
    hint: string;
    choose: (file: File) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).band;
  const [over, setOver] = React.useState(false);
  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file !== undefined) props.choose(file);
  };
  return (
    <label
      className={`books-drop${over ? " is-over" : ""}${props.busy ? " is-busy" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!props.busy) pick(event.dataTransfer.files);
      }}
    >
      <input
        type="file"
        className="books-drop-input"
        accept={BOOKS_RECEIPT_CONTENT_TYPES.join(",")}
        disabled={props.busy}
        onChange={(event) => {
          pick(event.target.files);
          event.target.value = "";
        }}
      />
      <FileUp size={20} aria-hidden="true" />
      <b>{props.busy ? text.adding : text.choose}</b>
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
    submit: (request: BooksNoReceiptRequest) => void;
    back: () => void;
  }>,
): React.ReactNode {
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
  const [amount, setAmount] = React.useState("");
  const [accountCode, setAccountCode] = React.useState(
    expenses.find((each) => each.value === "supplies")?.value ??
      expenses[0]?.value ??
      "",
  );
  const [paidBy, setPaidBy] = React.useState<BooksPaidBy>("drawer");
  const yen = amountOf(amount);
  const ready =
    bookDate !== "" &&
    payee.trim() !== "" &&
    purpose.trim() !== "" &&
    yen !== null &&
    accountCode !== "";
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
            disabled={props.busy}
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
            disabled={props.busy}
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
      <PaidByChoice value={paidBy} disabled={props.busy} onChange={setPaidBy} />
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
