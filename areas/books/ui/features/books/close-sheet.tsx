import React from "react";
import { Check, X } from "lucide-react";
import type {
  BooksMonthCloseCheck,
  BooksMonthClosePost,
  BooksMonthCloseResult,
  BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { LedgerCloseProof } from "@kiji-kinetics/ledger-contracts";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  type CrmColumn,
  EmptyState,
  readonlySheetCell,
  SheetGrid,
  Switch,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  accountLabel,
  dayWords,
  failureText,
  money,
  monthWords,
  subAccountLabel,
  type SetUpBooks,
} from "./books-format";
import { accountName, wholeYen } from "./entry-draft";
import {
  StatementDetail,
  StatementSide,
  useStatements,
} from "./statements-panel";
import { closeMonth, monthPackPath, readMonthClose } from "./requests";

/*
 * The Close sheet of the Books workbook (Plan 110 phase 7): the checks of
 * the month close, the count of the safe, the entries that the close posts,
 * and **Close <month>…** with its question in a dialog. A refused close names
 * the checks that fail and changed nothing. A closed month shows its proof
 * and the pack. The demo shows the checks with no control that writes.
 */

const CLOSE = "close";

type Proof = LedgerCloseProof["balances"][number];

export function CloseSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    live: boolean;
    /** Counts the changes of the books, from the room and from this page. */
    changes: number;
    /** The books changed: the month list and the month read again. */
    onClosed: () => void;
    showJournal: () => void;
    /** The bank account or card whose statement lines show, or null. */
    statement: string | null;
    showStatement: (subAccountCode: string | null) => void;
  }>,
): React.ReactNode {
  const { organisationId, view, month } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.close;
  const reader = React.useCallback(
    (signal: AbortSignal) => readMonthClose(organisationId, month, signal),
    [organisationId, month],
  );
  // The statements change the books from this sheet too: read again.
  const [written, setWritten] = React.useState(0);
  const read = useLatestRead(reader, { reloadOn: props.changes + written });
  const statements = useStatements({
    organisationId,
    month,
    onChanged: () => setWritten((count) => count + 1),
    changes: props.changes,
    shown: props.statement,
    show: props.showStatement,
  });
  const [count, setCount] = React.useState("");
  const [postDifference, setPostDifference] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [answer, setAnswer] = React.useState<BooksMonthCloseResult | null>(
    null,
  );
  const write = useMutation(
    (
      request: Readonly<{ safeCount: number; postSafeDifference: boolean }>,
      key: string,
    ) => closeMonth(organisationId, month, request, key),
  );
  React.useEffect(() => {
    setAnswer(null);
    setCount("");
    setPostDifference(false);
    setAsking(false);
  }, [month]);
  const state = write.state(CLOSE);
  const busy = state.kind === "running";
  const name = monthWords(month);

  if (read.read.kind === "failed")
    return (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    );
  if (read.read.kind !== "ready") return null;
  // A refused close shows its own checks until the books change.
  const close =
    answer?.outcome === "refused" && answer.close.month === month
      ? answer.close
      : read.read.value;
  if (close.state === "not_ended")
    return (
      <div className="books-sheet books-close">
        <EmptyState
          title={text.notEnded(name)}
          description={text.notEndedBody(name, dayWords(close.closesFrom))}
        />
      </div>
    );
  if (close.state === "closed")
    return (
      <ClosedMonth
        organisationId={organisationId}
        view={view}
        close={close}
        notice={answer?.outcome === "closed" ? text.closedNotice(name) : null}
        live={props.live}
      />
    );

  const counted = wholeYen(count);
  const failed = close.checks.filter((check) => check.state === "fail");
  const refused = answer?.outcome === "refused" ? failed.length : null;
  const differs = counted !== null && counted !== close.safeBalance;
  const yen = (amount: number) => money(view, amount);
  return (
    <div className="books-sheet books-close">
      {refused === null ? null : (
        <p className="books-close-refused" role="alert">
          <b>{text.refused(name, refused, answer?.postingStarted === true)}</b>
        </p>
      )}
      <ul className="books-checks">
        {close.checks.map((check) => (
          <CheckRow
            key={`${check.code}:${check.account?.subAccountCode ?? check.accountCode ?? ""}`}
            state={
              check.code === "safe"
                ? safeState(counted, close.safeBalance, postDifference)
                : check.state
            }
            title={
              check.account !== null
                ? text.statementTitle(accountName(check.account))
                : check.accountCode !== null
                  ? text.subAccountTitle(accountLabel(view, check.accountCode))
                  : text.titles[check.code]
            }
            detail={checkDetail(check, {
              text,
              yen,
              counted,
              postDifference: postDifference && differs,
              safeBalance: close.safeBalance,
            })}
            side={
              check.code === "safe" ? (
                <input
                  className="books-field books-close-count"
                  aria-label={text.countLabel}
                  placeholder={text.countPlaceholder}
                  inputMode="numeric"
                  value={count}
                  disabled={busy}
                  onChange={(event) => {
                    setCount(event.target.value);
                    setAnswer(null);
                  }}
                />
              ) : (check.code === "nothing_waits" && check.state === "fail") ||
                check.accountCode !== null ? (
                <Button variant="link" onClick={props.showJournal}>
                  {text.showJournal}
                </Button>
              ) : check.code === "bank" || check.code === "cards" ? (
                <StatementSide
                  check={check}
                  statements={statements}
                  live={props.live}
                />
              ) : null
            }
          />
        ))}
      </ul>
      <StatementDetail
        organisationId={organisationId}
        view={view}
        month={month}
        statements={statements}
        banks={close.checks.flatMap((check) =>
          check.code === "bank" && check.account !== null
            ? [
                {
                  subAccountCode: check.account.subAccountCode,
                  name: accountName(check.account),
                },
              ]
            : [],
        )}
        live={props.live}
        changes={props.changes + written}
      />
      {differs ? (
        <label className="books-close-difference">
          <Switch
            checked={postDifference}
            disabled={busy}
            onCheckedChange={(checked) => {
              setPostDifference(checked);
              setAnswer(null);
            }}
          />
          {text.postDifference}
        </label>
      ) : null}
      <PostsGrid
        posts={close.posts}
        yen={yen}
        title={
          close.posts.length === 0
            ? text.postsNone
            : text.posts(close.posts.length)
        }
      />
      <div className="books-closebar">
        <span className="books-muted">{text.never}</span>
        {props.live ? (
          <Button
            variant="primary"
            disabled={busy || counted === null}
            onClick={() => setAsking(true)}
          >
            {text.closeLabel(name)}
          </Button>
        ) : (
          <span className="books-muted">{text.demo}</span>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        question={text.question(name)}
        consequence={text.consequence}
        facts={[
          [text.closeFacts.safe, yen(counted ?? 0)],
          [text.closeFacts.posts, text.closeFacts.entries(close.posts.length)],
        ]}
        confirmLabel={busy ? text.closing : text.confirm}
        busy={busy}
        error={
          state.kind === "failed" ? failureText(state.error, messages) : null
        }
        onConfirm={() =>
          void write
            .run(CLOSE, {
              safeCount: counted ?? 0,
              postSafeDifference: postDifference && differs,
            })
            .then((outcome) => {
              if (outcome.kind !== "done") return;
              // A refused close shows its checks on the sheet.
              setAsking(false);
              setAnswer(outcome.value);
              if (outcome.value.outcome === "closed") props.onClosed();
            })
        }
        close={() => {
          write.reset(CLOSE);
          setAsking(false);
        }}
      />
    </div>
  );
}

type CloseText = (typeof BOOKS_MESSAGES)["en"]["close"];

/** One check of a close, of a month or of a year: its mark, words and control. */
export function CheckRow(
  props: Readonly<{
    state: BooksMonthCloseCheck["state"];
    title: string;
    detail: React.ReactNode;
    side: React.ReactNode;
  }>,
): React.ReactNode {
  const { state } = props;
  return (
    <li className="books-check" data-state={state}>
      <span className="books-check-mark" aria-hidden="true">
        {state === "ok" ? (
          <Check size={12} />
        ) : state === "fail" ? (
          <X size={12} />
        ) : null}
      </span>
      <div className="books-check-words">
        <b>{props.title}</b>
        <small>{props.detail}</small>
      </div>
      <div className="books-check-side">{props.side}</div>
    </li>
  );
}

/** The mark of the safe check follows the count that is typed now. */
function safeState(
  counted: number | null,
  books: number,
  postDifference: boolean,
): BooksMonthCloseCheck["state"] {
  if (counted === null) return "todo";
  return counted === books || postDifference ? "ok" : "fail";
}

/** The sentence of a check, from its facts and the count that is typed now. */
function checkDetail(
  check: BooksMonthCloseCheck,
  input: Readonly<{
    text: CloseText;
    yen: (amount: number) => string;
    counted: number | null;
    postDifference: boolean;
    safeBalance: number;
  }>,
): string {
  const { text, yen } = input;
  const dates = check.dates.map(dayWords).join(", ");
  const first = check.dates[0];
  switch (check.code) {
    case "earlier":
      return check.month === null
        ? text.earlierOk
        : text.earlierFail(monthWords(check.month));
    case "opening":
      return first === undefined
        ? text.openingFail
        : text.openingOk(dayWords(first), yen(check.books ?? 0));
    case "days":
      return check.state === "fail"
        ? text.daysFail(dates)
        : text.daysOk(check.count ?? 0);
    case "day_entries":
      return check.state === "fail"
        ? text.entriesFail(dates)
        : text.entriesOk(check.count ?? 0, dates);
    case "nothing_waits":
      return check.state === "fail"
        ? text.waitingFail(check.count ?? 0)
        : text.waitingOk;
    case "sub_accounts":
      return check.state === "fail"
        ? text.subAccountsFail(yen(check.books ?? 0))
        : check.state === "todo"
          ? text.subAccountsTodo(yen(check.books ?? 0))
          : text.subAccountsOk;
    case "drawer":
      return first === undefined || check.expected === null
        ? text.drawerTodo(yen(check.books ?? 0))
        : check.state === "ok"
          ? text.drawerOk(yen(check.expected), dayWords(first))
          : text.drawerFail(
              yen(check.books ?? 0),
              yen(check.expected),
              dayWords(first),
            );
    case "safe": {
      // The count that is typed now, else the count of the refused close.
      const counted = input.counted ?? check.expected;
      if (counted === null) return text.safeTodo(yen(input.safeBalance));
      const difference = counted - input.safeBalance;
      if (difference === 0) return text.safeOk(yen(counted));
      if (input.postDifference)
        return text.safePosted(yen(counted), yen(Math.abs(difference)));
      return text.safeFail(
        yen(counted),
        yen(input.safeBalance),
        yen(Math.abs(difference)),
        difference < 0,
      );
    }
    case "bank":
    case "cards": {
      const day = first === undefined ? "" : dayWords(first);
      if (check.account === null) return text.statementNone(check.code);
      if (check.expected === null)
        return text.statementTodo(
          monthWords(check.dates[0]?.slice(0, 7) ?? ""),
        );
      return check.state === "ok"
        ? text.statementOk(yen(check.expected), day)
        : text.statementFail(yen(check.books ?? 0), yen(check.expected), day);
    }
  }
}

type KeyedPost = BooksMonthClosePost & Readonly<{ key: string }>;

/**
 * The posts of the close, each with the key of its cells for the other
 * people (Plan 111): its kind and its place among the posts of that kind.
 * A key carries no memo and no amount.
 */
function keyedPosts(posts: readonly BooksMonthClosePost[]): KeyedPost[] {
  const seen = new Map<string, number>();
  return posts.map((post) => {
    const place = (seen.get(post.kind) ?? 0) + 1;
    seen.set(post.kind, place);
    return { ...post, key: `close-post:${post.kind}:${place}` };
  });
}

function PostsGrid(
  props: Readonly<{
    posts: readonly BooksMonthClosePost[];
    title: string;
    yen: (amount: number) => string;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).close;
  const rows = keyedPosts(props.posts);
  const columns: CrmColumn<KeyedPost>[] = [
    {
      id: "date",
      label: text.columns.date,
      width: 110,
      kind: "display",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "date",
          text.columns.date,
          dayWords(row.bookDate),
          "start",
          `${row.key}:date`,
        ),
    },
    {
      id: "entry",
      label: text.columns.entry,
      minWidth: 240,
      kind: "display",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "entry",
          text.columns.entry,
          row.memo,
          "start",
          `${row.key}:entry`,
        ),
    },
    {
      id: "amount",
      label: text.columns.amount,
      width: 150,
      kind: "display",
      align: "end",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "amount",
          text.columns.amount,
          row.amount === null ? text.atClose : props.yen(row.amount),
          "end",
          `${row.key}:amount`,
        ),
    },
  ];
  return (
    <div className="books-close-posts">
      <h3 className="books-close-title">{props.title}</h3>
      {props.posts.length === 0 ? null : (
        <SheetGrid
          label={props.title}
          className="books-grid"
          rows={rows}
          rowId={(row) => row.key}
          rowLabel={(row) => row.memo}
          columns={columns}
          hideCalculations
        />
      )}
    </div>
  );
}

/** A closed month: when it closed, its proof and its pack. */
function ClosedMonth(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    close: BooksMonthCloseView;
    notice: string | null;
    live: boolean;
  }>,
): React.ReactNode {
  const { view, close } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.close;
  const rows = close.proof?.balances ?? [];
  const accountOf = (row: Proof) =>
    row.subAccountCode === null
      ? accountLabel(view, row.accountCode)
      : `${accountLabel(view, row.accountCode)} · ${subAccountLabel(view.accounts, row.accountCode, row.subAccountCode)}`;
  const keyOf = (row: Proof) =>
    `close-proof:${row.accountCode}:${row.subAccountCode ?? ""}`;
  const columns: CrmColumn<Proof>[] = [
    {
      id: "account",
      label: text.proofColumns.account,
      minWidth: 200,
      kind: "display",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "account",
          text.proofColumns.account,
          accountOf(row),
          "start",
          `${keyOf(row)}:account`,
        ),
    },
    {
      id: "amount",
      label: text.proofColumns.amount,
      width: 170,
      kind: "display",
      align: "end",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "amount",
          text.proofColumns.amount,
          money(view, row.balance),
          "end",
          `${keyOf(row)}:amount`,
        ),
    },
    {
      id: "basis",
      label: text.proofColumns.basis,
      minWidth: 220,
      kind: "display",
      render: (row, index) =>
        readonlySheetCell(
          index,
          "basis",
          text.proofColumns.basis,
          text.basis[row.basis] ?? row.basis,
          "start",
          `${keyOf(row)}:basis`,
        ),
    },
  ];
  return (
    <div className="books-sheet books-close">
      {props.notice === null ? null : (
        <p className="books-notice" role="status">
          {props.notice}
        </p>
      )}
      <p className="books-muted">
        {text.closedOn(
          close.closedAt === null ? "" : dayWords(close.closedAt.slice(0, 10)),
        )}
      </p>
      {rows.length === 0 ? null : (
        <div className="books-close-posts">
          <h3 className="books-close-title">{text.proofTitle}</h3>
          <SheetGrid
            label={text.proofTitle}
            className="books-grid"
            rows={[...rows]}
            rowId={keyOf}
            rowLabel={accountOf}
            columns={columns}
            hideCalculations
          />
        </div>
      )}
      {props.live ? (
        <div className="books-close-posts">
          <h3 className="books-close-title">{text.packTitle}</h3>
          <div>
            <ButtonLink
              variant="secondary"
              to={monthPackPath(props.organisationId, close.month)}
              reloadDocument
              download={`books-${close.month}.zip`}
              title={messages.workbook.downloadTitle}
            >
              {messages.workbook.download}
            </ButtonLink>
          </div>
        </div>
      ) : null}
    </div>
  );
}
