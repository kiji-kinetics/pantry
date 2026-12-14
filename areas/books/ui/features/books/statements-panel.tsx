import React from "react";
import type { BooksMonthCloseCheck } from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { BooksNoReceiptRequest } from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  BooksPayrollResult,
  BooksReceiptAsk,
  BooksStatementAccounts,
  BooksStatementColumns,
  BooksStatementLine,
  BooksStatementUploadResult,
  BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  Button,
  type CrmColumn,
  readonlySheetCell,
  SelectField,
  SheetGrid,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  dayWords,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { accountName, wholeYen } from "./entry-draft";
import { NoReceiptForm } from "./receipt-forms";
import {
  addLineReceipt,
  addStatementAccount,
  postNoReceipt,
  postPayroll,
  postProviderFee,
  readStatement,
  readStatementAccounts,
  setCardHolder,
  setPayoutBank,
  uploadStatement,
} from "./requests";

/*
 * The bank and card statements on the Close sheet (Plan 110 phase 7, part
 * 2). Each bank account and card has its check with **Upload the
 * statement** beside it; with none, **Add a bank account** or **Add a
 * card**. A file whose columns Pantry does not know asks for the map one
 * time in a flat step. **Show the lines** lists the statement with the
 * entry of each line; a line with no entry has **Add a receipt** and **No
 * receipt**, and a KOMOJU or GMO payout takes the fee of its statement.
 * Beside a card, an admin chooses its holder: Sous Chef asks the holder for
 * the receipt of a card line with no entry, and the admins for a bank line.
 * Each line that waits says whom Sous Chef asked and when, or why nobody
 * was asked.
 * Under the checks, **Upload a payroll file** posts the pay runs. The demo
 * shows the checks, the holder of each card and the lines that wait, with
 * no control that writes.
 */

type Text = (typeof BOOKS_MESSAGES)["en"]["statements"];

type Change =
  | Readonly<{
      kind: "upload";
      subAccountCode: string;
      file: File;
      columns: BooksStatementColumns | null;
    }>
  | Readonly<{
      kind: "account";
      bank: boolean;
      name: string;
      closingDay?: number;
    }>
  | Readonly<{ kind: "fee"; lineId: string; fee: number; version: number }>
  | Readonly<{ kind: "receipt"; lineId: string; file: File }>
  | Readonly<{ kind: "noReceipt"; request: BooksNoReceiptRequest }>
  | Readonly<{ kind: "payroll"; file: File; paidFrom: string }>
  | Readonly<{ kind: "holder"; subAccountCode: string; userId: string | null }>
  | Readonly<{
      kind: "payoutBank";
      provider: string;
      subAccountCode: string | null;
    }>;

type Answer =
  | Readonly<{
      kind: "upload";
      result: BooksStatementUploadResult;
      file: File;
      subAccountCode: string;
    }>
  | Readonly<{ kind: "payroll"; result: BooksPayrollResult }>
  | Readonly<{ kind: "done" }>;

const WRITE = "statements";

/** The state and the actions of the statements of one month. */
export function useStatements(
  props: Readonly<{
    organisationId: string;
    month: string;
    /** The books changed: the close reads again. */
    onChanged: () => void;
    changes: number;
    /**
     * The account whose lines show, or null. The workbook keeps it, so that
     * a follow of another person opens the same lines (Plan 111).
     */
    shown: string | null;
    show: (subAccountCode: string | null) => void;
  }>,
) {
  const { organisationId, month } = props;
  const [written, setWritten] = React.useState(0);
  const accountsReader = React.useCallback(
    (signal: AbortSignal): Promise<BooksStatementAccounts> =>
      readStatementAccounts(organisationId, signal),
    [organisationId],
  );
  const accountsRead = useLatestRead(accountsReader, {
    reloadOn: props.changes + written,
  });
  const accounts =
    accountsRead.read.kind === "ready" ? accountsRead.read.value : null;
  const [adding, setAdding] = React.useState<"bank" | "card" | null>(null);
  const [mapping, setMapping] = React.useState<Readonly<{
    subAccountCode: string;
    file: File;
    headers: readonly string[];
    sample: readonly (readonly string[])[];
    fileName: string;
  }> | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const text = useMessages(BOOKS_MESSAGES).statements;
  const write = useMutation(
    async (change: Change, key: string): Promise<Answer> => {
      switch (change.kind) {
        case "upload":
          return {
            kind: "upload",
            file: change.file,
            subAccountCode: change.subAccountCode,
            result: await uploadStatement(
              organisationId,
              {
                subAccountCode: change.subAccountCode,
                month,
                file: change.file,
                columns: change.columns,
              },
              key,
            ),
          };
        case "account":
          await addStatementAccount(
            organisationId,
            {
              kind: change.bank ? "bank" : "card",
              name: change.name,
              ...(change.closingDay === undefined
                ? {}
                : { closingDay: change.closingDay }),
            },
            key,
          );
          return { kind: "done" };
        case "fee":
          await postProviderFee(
            organisationId,
            change.lineId,
            { fee: change.fee, version: change.version },
            key,
          );
          return { kind: "done" };
        case "receipt":
          await addLineReceipt(organisationId, change.lineId, change.file, key);
          return { kind: "done" };
        case "noReceipt":
          await postNoReceipt(organisationId, change.request, key);
          return { kind: "done" };
        case "holder":
          await setCardHolder(
            organisationId,
            change.subAccountCode,
            { userId: change.userId },
            key,
          );
          return { kind: "done" };
        case "payoutBank":
          await setPayoutBank(
            organisationId,
            change.provider,
            { subAccountCode: change.subAccountCode },
            key,
          );
          return { kind: "done" };
        case "payroll":
          return {
            kind: "payroll",
            result: await postPayroll(
              organisationId,
              change.file,
              {
                paidFrom:
                  change.paidFrom === ""
                    ? { kind: "unpaid" }
                    : { kind: "bank", subAccountCode: change.paidFrom },
              },
              key,
            ),
          };
      }
    },
  );
  const state = write.state(WRITE);
  const run = (change: Change) => {
    setNotice(null);
    void write.run(WRITE, change).then((outcome) => {
      if (outcome.kind !== "done") return;
      const answer = outcome.value;
      if (
        answer.kind === "upload" &&
        answer.result.outcome === "columns_needed"
      ) {
        setMapping({
          subAccountCode: answer.subAccountCode,
          file: answer.file,
          headers: answer.result.headers,
          sample: answer.result.sample,
          fileName: answer.result.fileName,
        });
        return;
      }
      setMapping(null);
      setAdding(null);
      if (answer.kind === "upload" && answer.result.outcome === "read") {
        const { added, known, matched, waiting } = answer.result;
        setNotice(text.read(added, known, matched, waiting));
        props.show(answer.subAccountCode);
      }
      if (answer.kind === "payroll")
        setNotice(
          text.payrollPosted(answer.result.posted, answer.result.inBooks),
        );
      setWritten((count) => count + 1);
      props.onChanged();
    });
  };
  return {
    accounts,
    shown: props.shown,
    setShown: props.show,
    adding,
    setAdding,
    mapping,
    setMapping,
    notice,
    busy: state.kind === "running",
    error: state.kind === "failed" ? state.error : null,
    run,
  };
}

export type Statements = ReturnType<typeof useStatements>;

/** A file input behind a button. */
function FileButton(
  props: Readonly<{
    label: string;
    accept: string;
    disabled: boolean;
    variant?: "secondary" | "link";
    choose: (file: File) => void;
  }>,
): React.ReactNode {
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={props.accept}
        hidden
        aria-label={props.label}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) props.choose(file);
        }}
      />
      <Button
        variant={props.variant ?? "secondary"}
        disabled={props.disabled}
        onClick={() => input.current?.click()}
      >
        {props.label}
      </Button>
    </>
  );
}

const CSV = ".csv,text/csv";

/** The side of a bank or card check: the upload and the lines, or the add. */
export function StatementSide(
  props: Readonly<{
    check: BooksMonthCloseCheck;
    statements: Statements;
    live: boolean;
  }>,
): React.ReactNode {
  const { check, statements } = props;
  const text = useMessages(BOOKS_MESSAGES).statements;
  if (check.account === null)
    return props.live ? (
      <Button
        variant="secondary"
        disabled={statements.busy}
        onClick={() =>
          statements.setAdding(check.code === "bank" ? "bank" : "card")
        }
      >
        {check.code === "bank" ? text.addBank : text.addCard}
      </Button>
    ) : null;
  const sub = check.account.subAccountCode;
  const shown = statements.shown === sub;
  const card = statements.accounts?.accounts.find(
    (each) => each.subAccountCode === sub && each.kind === "card",
  );
  return (
    <span className="books-statement-side">
      {card === undefined ? null : !props.live ? (
        <span className="books-muted">
          {text.holderIs(card.holder?.name ?? null)}
        </span>
      ) : (
        <SelectField
          className="books-labelled"
          label={text.holder}
          items={[
            { value: "", label: text.holderNone },
            ...(statements.accounts?.members ?? []).map((member) => ({
              value: member.userId,
              label: member.name,
            })),
          ]}
          value={card.holder?.userId ?? ""}
          onChange={(value) => {
            const userId = value === null || value === "" ? null : value;
            if (userId !== (card.holder?.userId ?? null) && !statements.busy)
              statements.run({ kind: "holder", subAccountCode: sub, userId });
          }}
        />
      )}
      {props.live ? (
        <FileButton
          label={
            statements.busy
              ? text.uploading
              : check.expected === null
                ? text.upload
                : text.uploadAgain
          }
          accept={CSV}
          disabled={statements.busy}
          choose={(file) =>
            statements.run({
              kind: "upload",
              subAccountCode: sub,
              file,
              columns: null,
            })
          }
        />
      ) : null}
      {check.count === null || check.count === 0 ? null : (
        <Button
          variant="link"
          onClick={() => statements.setShown(shown ? null : sub)}
        >
          {shown ? text.hide : text.show}
        </Button>
      )}
    </span>
  );
}

/**
 * What shows under the checks: the form of a new account, the map of a
 * file, the answer of the last upload, the lines of the account that is
 * shown, and the payroll upload.
 */
export function StatementDetail(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    statements: Statements;
    banks: readonly Readonly<{ subAccountCode: string; name: string }>[];
    live: boolean;
    changes: number;
  }>,
): React.ReactNode {
  const { statements } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.statements;
  const code =
    statements.error === null ? null : controlRefusalCode(statements.error);
  const failed =
    statements.error === null
      ? null
      : code !== null && Object.hasOwn(text.failed, code)
        ? text.failed[code]!
        : failureText(statements.error, messages);
  return (
    <div className="books-statements">
      {statements.adding === null ? null : (
        <AccountForm statements={statements} text={text} />
      )}
      {statements.mapping === null ? null : (
        <ColumnsStep statements={statements} text={text} />
      )}
      {statements.notice === null ? null : (
        <p className="books-notice" role="status">
          {statements.notice}
        </p>
      )}
      {failed === null ? null : (
        <p className="error-text" role="alert">
          {failed}
        </p>
      )}
      {statements.shown === null ? null : (
        <StatementLines
          organisationId={props.organisationId}
          view={props.view}
          month={props.month}
          subAccountCode={statements.shown}
          statements={statements}
          live={props.live}
          changes={props.changes}
        />
      )}
      {props.live && props.banks.length > 1 ? (
        <PayoutBanks statements={statements} banks={props.banks} text={text} />
      ) : null}
      {props.live ? (
        <Payroll statements={statements} banks={props.banks} text={text} />
      ) : null}
    </div>
  );
}

function AccountForm(
  props: Readonly<{ statements: Statements; text: Text }>,
): React.ReactNode {
  const { statements, text } = props;
  const bank = statements.adding === "bank";
  const [name, setName] = React.useState("");
  const [day, setDay] = React.useState("");
  const closingDay = Number(day);
  const ready =
    name.trim() !== "" &&
    (bank ||
      (Number.isInteger(closingDay) && closingDay >= 1 && closingDay <= 31));
  return (
    <form
      className="books-fields books-statement-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || statements.busy) return;
        statements.run({
          kind: "account",
          bank,
          name: name.trim(),
          ...(bank ? {} : { closingDay }),
        });
      }}
    >
      <label className="books-labelled books-labelled-wide">
        <span className="books-field-label">{text.name}</span>
        <input
          className="books-field"
          value={name}
          maxLength={80}
          placeholder={bank ? text.bankHint : text.cardHint}
          disabled={statements.busy}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {bank ? null : (
        <label className="books-labelled">
          <span className="books-field-label">{text.closingDay}</span>
          <input
            className="books-field books-amount-input"
            value={day}
            inputMode="numeric"
            placeholder={text.closingDayHint}
            disabled={statements.busy}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
      )}
      <div className="books-band-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={!ready || statements.busy}
        >
          {statements.busy ? text.adding : text.add}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={statements.busy}
          onClick={() => statements.setAdding(null)}
        >
          {text.back}
        </Button>
      </div>
    </form>
  );
}

const COLUMN_FIELDS = [
  "date",
  "text",
  "moneyOut",
  "moneyIn",
  "amount",
  "balance",
] as const;

/** The one-time map of a file whose columns Pantry does not know. */
function ColumnsStep(
  props: Readonly<{ statements: Statements; text: Text }>,
): React.ReactNode {
  const { statements, text } = props;
  const mapping = statements.mapping!;
  const headers = mapping.headers.filter((each) => each !== "");
  const [map, setMap] = React.useState<
    Record<(typeof COLUMN_FIELDS)[number], string>
  >(() => ({
    date: headers[0] ?? "",
    text: headers[1] ?? "",
    moneyOut: headers[2] ?? "",
    moneyIn: headers[3] ?? "",
    amount: "",
    balance: headers[4] ?? "",
  }));
  const items = [
    { value: "", label: text.columnsNone },
    ...headers.map((each) => ({ value: each, label: each })),
  ];
  const ready =
    map.date !== "" &&
    map.text !== "" &&
    (map.amount !== "" || (map.moneyOut !== "" && map.moneyIn !== ""));
  return (
    <section className="books-columns">
      <h3 className="books-close-title">
        {text.columnsTitle(mapping.fileName)}
      </h3>
      <p className="books-muted">{text.columnsBody}</p>
      <table className="books-columns-sample">
        <tbody>
          <tr>
            {mapping.headers.map((cell, index) => (
              <th key={index}>{cell}</th>
            ))}
          </tr>
          {mapping.sample.map((row, index) => (
            <tr key={index}>
              {row.map((cell, place) => (
                <td key={place}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="books-fields">
        {COLUMN_FIELDS.map((field) => (
          <SelectField
            key={field}
            className="books-labelled"
            label={text.columnsNeeds[field]}
            items={
              field === "date" || field === "text" ? items.slice(1) : items
            }
            value={map[field]}
            onChange={(value) =>
              setMap((current) => ({ ...current, [field]: value ?? "" }))
            }
          />
        ))}
      </div>
      <p className="books-muted">{text.columnsNote}</p>
      <div className="books-band-actions">
        <Button
          variant="primary"
          disabled={!ready || statements.busy}
          onClick={() =>
            statements.run({
              kind: "upload",
              subAccountCode: mapping.subAccountCode,
              file: mapping.file,
              columns: {
                date: map.date,
                text: map.text,
                moneyOut: map.moneyOut === "" ? null : map.moneyOut,
                moneyIn: map.moneyIn === "" ? null : map.moneyIn,
                amount: map.amount === "" ? null : map.amount,
                balance: map.balance === "" ? null : map.balance,
              },
            })
          }
        >
          {statements.busy ? text.uploading : text.columnsKeep}
        </Button>
        <Button
          variant="link"
          disabled={statements.busy}
          onClick={() => statements.setMapping(null)}
        >
          {text.back}
        </Button>
      </div>
    </section>
  );
}

/** The lines of a statement with the entry of each, and the lines that wait. */
function StatementLines(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    subAccountCode: string;
    statements: Statements;
    live: boolean;
    changes: number;
  }>,
): React.ReactNode {
  const { organisationId, view, month, subAccountCode, statements } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.statements;
  const reader = React.useCallback(
    (signal: AbortSignal) =>
      readStatement(organisationId, subAccountCode, month, signal),
    [organisationId, subAccountCode, month],
  );
  const read = useLatestRead(reader, { reloadOn: props.changes });
  if (read.read.kind === "failed")
    return (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    );
  if (read.read.kind !== "ready") return null;
  const statement = read.read.value;
  const yen = (amount: number) => money(view, amount);
  const waiting = statement.lines.filter(
    (line) => line.state === "waiting" || line.state === "fee",
  );
  return (
    <section className="books-close-posts">
      <h3 className="books-close-title">
        {`${accountName(statement.account)} · ${monthWords(month)}`}
      </h3>
      <p className="books-muted">
        {statement.files.length === 0
          ? text.noFile
          : text.period(
              dayWords(statement.from),
              dayWords(statement.to),
              statement.lines.length,
            )}
        {statement.closingBalance === null
          ? ""
          : ` · ${text.closingBalance(dayWords(statement.to), yen(statement.closingBalance))}`}
      </p>
      {statement.lines.length === 0 ? null : (
        <LinesGrid statement={statement} text={text} yen={yen} />
      )}
      {waiting.map((line) => (
        <WaitingLine
          key={line.lineId}
          line={line}
          view={view}
          statements={statements}
          text={text}
          yen={yen}
          live={props.live}
        />
      ))}
    </section>
  );
}

/**
 * The key of a line's cells for the other people (Plan 111): its id. A key
 * carries no text and no amount.
 */
const statementLineKey = (row: BooksStatementLine) => `statement:${row.lineId}`;

function LinesGrid(
  props: Readonly<{
    statement: BooksStatementView;
    text: Text;
    yen: (amount: number) => string;
  }>,
): React.ReactNode {
  const { statement, text, yen } = props;
  const bank = statement.account.kind === "bank";
  const cell =
    (
      id: string,
      label: string,
      value: (row: BooksStatementLine) => string,
      end = false,
    ) =>
    (row: BooksStatementLine, index: number) =>
      readonlySheetCell(
        index,
        id,
        label,
        value(row),
        end ? "end" : undefined,
        `${statementLineKey(row)}:${id}`,
      );
  const columns: CrmColumn<BooksStatementLine>[] = [
    {
      id: "date",
      label: text.columns.date,
      width: 90,
      kind: "display",
      render: cell("date", text.columns.date, (row) => dayWords(row.date)),
    },
    {
      id: "text",
      label: text.columns.text,
      minWidth: 180,
      kind: "display",
      render: cell("text", text.columns.text, (row) => row.text),
    },
    ...(bank
      ? [
          {
            id: "out",
            label: text.columns.out,
            width: 110,
            kind: "display" as const,
            align: "end" as const,
            render: cell(
              "out",
              text.columns.out,
              (row) => (row.amount < 0 ? yen(-row.amount) : ""),
              true,
            ),
          },
          {
            id: "in",
            label: text.columns.in,
            width: 110,
            kind: "display" as const,
            align: "end" as const,
            render: cell(
              "in",
              text.columns.in,
              (row) => (row.amount > 0 ? yen(row.amount) : ""),
              true,
            ),
          },
        ]
      : [
          {
            id: "amount",
            label: text.columns.amount,
            width: 120,
            kind: "display" as const,
            align: "end" as const,
            render: cell(
              "amount",
              text.columns.amount,
              (row) => yen(row.amount),
              true,
            ),
          },
        ]),
    {
      id: "balance",
      label: text.columns.balance,
      width: 120,
      kind: "display",
      align: "end",
      render: cell(
        "balance",
        text.columns.balance,
        (row) => yen(row.balance),
        true,
      ),
    },
    {
      id: "entry",
      label: text.columns.entry,
      minWidth: 220,
      kind: "display",
      render: cell("entry", text.columns.entry, (row) =>
        row.state === "matched"
          ? row.entries.map((each) => each.memo).join(" · ")
          : text.states[row.state],
      ),
    },
  ];
  return (
    <SheetGrid
      label={accountName(statement.account)}
      className="books-grid"
      rows={[...statement.lines]}
      rowId={statementLineKey}
      rowLabel={(row) => row.text}
      columns={columns}
      hideCalculations
    />
  );
}

/** A line with no entry: the fee of a payout, or a receipt or "No receipt". */
function WaitingLine(
  props: Readonly<{
    line: BooksStatementLine;
    view: SetUpBooks;
    statements: Statements;
    text: Text;
    yen: (amount: number) => string;
    /** The demo shows the line and its ask with no control. */
    live: boolean;
  }>,
): React.ReactNode {
  const { line, statements, text } = props;
  const [fee, setFee] = React.useState("");
  const [noReceipt, setNoReceipt] = React.useState(false);
  const typed = wholeYen(fee);
  const version = line.draftVersion;
  return (
    <div className="books-statement-line" data-state={line.state}>
      <span>
        <b>{dayWords(line.date)}</b> {line.text} ·{" "}
        {props.yen(Math.abs(line.amount))}
        {line.ask === null && line.state !== "fee" ? null : (
          <span className="books-muted books-statement-ask">
            {line.ask === null ? text.feeNote : askWords(line.ask, text)}
          </span>
        )}
      </span>
      {!props.live ? null : line.state === "fee" ? (
        <span className="books-statement-fee">
          <input
            className="books-field books-amount-input"
            aria-label={text.fee}
            placeholder={text.fee}
            inputMode="numeric"
            value={fee}
            disabled={statements.busy}
            onChange={(event) => setFee(event.target.value)}
          />
          <Button
            variant="primary"
            disabled={typed === null || version === null || statements.busy}
            onClick={() =>
              statements.run({
                kind: "fee",
                lineId: line.lineId,
                fee: typed ?? 0,
                version: version ?? 1,
              })
            }
          >
            {text.postFee}
          </Button>
        </span>
      ) : noReceipt ? (
        <NoReceiptForm
          view={props.view}
          bookDate={line.date}
          busy={statements.busy}
          line={{ amount: Math.abs(line.amount) }}
          submit={(request) =>
            statements.run({
              kind: "noReceipt",
              request: { ...request, statementLineId: line.lineId },
            })
          }
          back={() => setNoReceipt(false)}
        />
      ) : (
        <span className="books-statement-side">
          <FileButton
            label={text.addReceipt}
            accept="image/jpeg,image/png,image/webp,application/pdf"
            disabled={statements.busy}
            variant="link"
            choose={(file) =>
              statements.run({ kind: "receipt", lineId: line.lineId, file })
            }
          />
          <Button
            variant="link"
            disabled={statements.busy}
            onClick={() => setNoReceipt(true)}
          >
            {text.noReceipt}
          </Button>
        </span>
      )}
    </div>
  );
}

/** Whom Sous Chef asked for the receipt of a line, or why nobody. */
function askWords(ask: BooksReceiptAsk, text: Text): string {
  if (ask.kind === "not_asked") return text.notAsked(ask.reason, ask.name);
  const at = new Date(ask.askedAt);
  const day = [
    at.getFullYear(),
    String(at.getMonth() + 1).padStart(2, "0"),
    String(at.getDate()).padStart(2, "0"),
  ].join("-");
  return text.asked(ask.name, dayWords(day));
}

/** The payroll upload: the account of the net pay and the file. */
/** The names of the providers whose payouts Books posts. */
const PROVIDER_NAMES: Readonly<Record<string, string>> = { square: "Square" };

/**
 * The bank account of each provider's payouts, for a shop with two or more
 * bank accounts: with none chosen, each payout waits for a person.
 */
function PayoutBanks(
  props: Readonly<{
    statements: Statements;
    banks: readonly Readonly<{ subAccountCode: string; name: string }>[];
    text: Text;
  }>,
): React.ReactNode {
  const { statements, text, banks } = props;
  return (
    <div className="books-fields">
      {(statements.accounts?.payoutBanks ?? []).map((each) => (
        <SelectField
          key={each.provider}
          className="books-labelled"
          label={text.payoutBank(
            PROVIDER_NAMES[each.provider] ?? each.provider,
          )}
          items={[
            { value: "", label: text.payoutBankNone },
            ...banks.map((bank) => ({
              value: bank.subAccountCode,
              label: bank.name,
            })),
          ]}
          value={each.subAccountCode ?? ""}
          onChange={(value) => {
            const subAccountCode =
              value === null || value === "" ? null : value;
            if (subAccountCode !== each.subAccountCode && !statements.busy)
              statements.run({
                kind: "payoutBank",
                provider: each.provider,
                subAccountCode,
              });
          }}
        />
      ))}
    </div>
  );
}

function Payroll(
  props: Readonly<{
    statements: Statements;
    banks: readonly Readonly<{ subAccountCode: string; name: string }>[];
    text: Text;
  }>,
): React.ReactNode {
  const { statements, text, banks } = props;
  const [paidFrom, setPaidFrom] = React.useState(
    banks[0]?.subAccountCode ?? "",
  );
  return (
    <section className="books-close-posts">
      <h3 className="books-close-title">{text.payrollTitle}</h3>
      <p className="books-muted">{text.payrollBody}</p>
      <div className="books-fields">
        <SelectField
          className="books-labelled"
          label={text.payrollFrom}
          items={[
            ...banks.map((bank) => ({
              value: bank.subAccountCode,
              label: bank.name,
            })),
            { value: "", label: text.payrollUnpaid },
          ]}
          value={paidFrom}
          onChange={(value) => setPaidFrom(value ?? "")}
        />
        <FileButton
          label={text.payrollUpload}
          accept={CSV}
          disabled={statements.busy}
          choose={(file) => statements.run({ kind: "payroll", file, paidFrom })}
        />
      </div>
    </section>
  );
}
