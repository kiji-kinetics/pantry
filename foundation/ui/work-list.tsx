import { ProductThumb } from "./product-thumb";
import React from "react";

import { Button, ButtonLink } from "./button";
import "./work-list.css";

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
  /** The photo of the row's product, when the row is about one. */
  image?: string | undefined;
  note: string | null;
  /** The one number of the row, with its unit when it has one. */
  amount: string | null;
  /** A row with nothing to do. It reads muted. */
  quiet: boolean;
  action: WorkListAction | null;
  /** Why the last write of the row failed, in the words of the Platform. */
  problem: string | null;
}>;

/** What a list shows while its read runs, after it failed, and with rows. */
export type WorkListContent =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "ready"; rows: readonly WorkListRow[] }>;

/**
 * A titled list of work for a person: each row is one thing to do, with one
 * number at most and one action at most. The Today page is four of them.
 */
export function WorkList(
  props: Readonly<{
    title: string;
    content: WorkListContent;
    /** The one line of a list with no rows. */
    empty: string;
    /** Where a person makes the first row of an empty list. */
    emptyAction?: Readonly<{ label: string; to: string }>;
  }>,
): React.ReactNode {
  const titleId = React.useId();
  return (
    <section className="work-list" aria-labelledby={titleId}>
      <h2 id={titleId}>{props.title}</h2>
      {renderWorkListContent(props)}
    </section>
  );
}

function renderWorkListContent(
  props: Readonly<{
    title: string;
    content: WorkListContent;
    empty: string;
    emptyAction?: Readonly<{ label: string; to: string }>;
  }>,
): React.ReactNode {
  const { content } = props;
  if (content.kind === "loading")
    return (
      <p className="work-list-line" role="status">
        Loading…
      </p>
    );
  if (content.kind === "unavailable")
    return (
      <p className="work-list-line" role="status">
        {props.title} could not be read.
      </p>
    );
  if (content.rows.length === 0)
    return (
      <p className="work-list-line">
        {props.empty}
        {props.emptyAction === undefined ? null : (
          <>
            {" "}
            <ButtonLink variant="link" to={props.emptyAction.to}>
              {props.emptyAction.label}
            </ButtonLink>
          </>
        )}
      </p>
    );
  // When one row has a photo, each row has a picture, so the names line up.
  const pictures = content.rows.some((row) => row.image !== undefined);
  return (
    <ul className="work-list-rows">
      {content.rows.map((row) => renderRow(row, pictures))}
    </ul>
  );
}

function renderRow(row: WorkListRow, pictures: boolean): React.ReactNode {
  return (
    <li key={row.id} data-quiet={row.quiet}>
      {pictures ? (
        <ProductThumb title={row.title} imageUrl={row.image} size="row" />
      ) : null}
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
  );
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
