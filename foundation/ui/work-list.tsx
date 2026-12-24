import React from "react";

import { defineMessages } from "@kiji-kinetics/std/language";
import { Button, ButtonLink } from "./button";
import { useMessages } from "./language";
import "./work-list.css";

const MESSAGES = defineMessages({
  en: {
    loading: "Loading…",
    /** The one row of a source whose read failed. */
    couldNotBeRead: (name: string) => `${name} could not be read.`,
  },
  ja: {
    loading: "読み込み中…",
    couldNotBeRead: (name) => `${name}を読み込めませんでした。`,
  },
});

/**
 * The one action of a row. `write` changes a record from this page, and
 * `open` opens the page where the person does the work.
 */
export type WorkListAction =
  | Readonly<{
      kind: "write";
      label: string;
      run: () => void;
      /** The write runs: the button does not take a second press. */
      busy: boolean;
    }>
  | Readonly<{ kind: "open"; label: string; to: string }>;

export type WorkListRow = Readonly<{
  id: string;
  title: string;
  /** The kind of this row, when it is not the kind of its rows. */
  kind?: string;
  /** A small picture of the thing before its title: the photo of a product. */
  picture?: React.ReactNode;
  note: string | null;
  /** The one number of the row, with its unit when it has one. */
  amount: string | null;
  /** A row with nothing to do. The list does not show it. */
  quiet: boolean;
  action: WorkListAction | null;
  /** Why the last write of the row failed, in the words of the Platform. */
  problem: string | null;
}>;

/** What a source of rows gives while its read runs, after it failed, and with rows. */
export type WorkListContent =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "ready"; rows: readonly WorkListRow[] }>;

/** What one source of rows tells its list: how many rows it shows. */
type SourceCount = Readonly<{ rows: number; settled: boolean }>;

const WorkListCounts = React.createContext<
  ((source: string, count: SourceCount | null) => void) | null
>(null);

/**
 * One list of work for a person: each row is one thing to do, on one line,
 * with one number at most and one action at most. Its children are `WorkRows`, one for each
 * source of work, so that the areas of the Portal fill one list. A list with
 * no row shows the `empty` line.
 */
export function WorkList(
  props: Readonly<{
    title: string;
    /** The one line of a list with no rows. */
    empty: string;
    /** Called with the number of rows on screen, when it changes. */
    onCount?: (rows: number) => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const titleId = React.useId();
  const messages = useMessages(MESSAGES);
  const [counts, setCounts] = React.useState<ReadonlyMap<string, SourceCount>>(
    () => new Map(),
  );
  const report = React.useCallback(
    (source: string, count: SourceCount | null) => {
      setCounts((current) => {
        const before = current.get(source);
        if (count === null) {
          if (before === undefined) return current;
          const next = new Map(current);
          next.delete(source);
          return next;
        }
        if (before?.rows === count.rows && before.settled === count.settled)
          return current;
        return new Map(current).set(source, count);
      });
    },
    [],
  );
  let rows = 0;
  let settled = true;
  for (const count of counts.values()) {
    rows += count.rows;
    settled &&= count.settled;
  }
  const { onCount } = props;
  React.useEffect(() => onCount?.(rows), [onCount, rows]);
  return (
    <section className="work-list" aria-labelledby={titleId}>
      <h2 id={titleId}>{props.title}</h2>
      {/* The sources stay mounted with no row, so that their reads run. */}
      <ul className="work-list-rows" hidden={rows === 0}>
        <WorkListCounts.Provider value={report}>
          {props.children}
        </WorkListCounts.Provider>
      </ul>
      {rows > 0 ? null : (
        <p className="work-list-line" role={settled ? undefined : "status"}>
          {settled ? props.empty : messages.loading}
        </p>
      )}
    </section>
  );
}

/**
 * The rows of one source of work, inside a `WorkList`. Each row starts with
 * the `kind` of its work. A quiet row has nothing to do, so the list does not
 * show it. A source whose read failed is one row that says so: a failed read
 * must not look like a day with no work.
 */
export function WorkRows(
  props: Readonly<{
    /** The kind of each row: "Bake", "Order", "Pack", "Problem". */
    kind: string;
    /** The name of the source in "… could not be read". */
    name: string;
    content: WorkListContent;
  }>,
): React.ReactNode {
  const source = React.useId();
  const report = React.useContext(WorkListCounts);
  const messages = useMessages(MESSAGES);
  const { content } = props;
  const rows =
    content.kind === "ready" ? content.rows.filter((row) => !row.quiet) : [];
  const shown = content.kind === "unavailable" ? 1 : rows.length;
  const settled = content.kind !== "loading";
  React.useEffect(() => {
    report?.(source, { rows: shown, settled });
  }, [report, source, shown, settled]);
  React.useEffect(() => () => report?.(source, null), [report, source]);
  if (content.kind === "unavailable")
    return (
      <li>
        <span className="work-list-kind">{props.kind}</span>
        <div className="work-list-main">
          <strong role="status">{messages.couldNotBeRead(props.name)}</strong>
        </div>
      </li>
    );
  return rows.map((row) => (
    <li key={row.id}>
      <span className="work-list-kind">{row.kind ?? props.kind}</span>
      {row.picture === undefined ? null : (
        <span className="work-list-picture">{row.picture}</span>
      )}
      <div className="work-list-main">
        <strong>{row.title}</strong>
        {row.note === null ? null : <span>{row.note}</span>}
        {row.problem === null ? null : (
          <span className="work-list-problem" role="alert">
            {row.problem}
          </span>
        )}
      </div>
      {row.amount === null ? null : (
        <span className="work-list-amount">{row.amount}</span>
      )}
      <span className="work-list-action">{renderAction(row.action)}</span>
    </li>
  ));
}

function renderAction(action: WorkListAction | null): React.ReactNode {
  if (action === null) return null;
  if (action.kind === "write")
    return (
      <Button disabled={action.busy} onClick={action.run}>
        {action.label}
      </Button>
    );
  return <ButtonLink to={action.to}>{action.label}</ButtonLink>;
}
