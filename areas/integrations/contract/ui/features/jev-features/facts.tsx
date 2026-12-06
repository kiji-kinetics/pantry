import React from "react";

export type JevFact = readonly [label: string, value: React.ReactNode];

/**
 * A Jev page that shows one line in place of its content: a status while it
 * loads, or an alert with its retry when the load failed.
 */
export function JevPageNotice(props: {
  readonly kind: "status" | "alert";
  readonly children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="jev-page">
      {props.kind === "alert" ? (
        <p role="alert">{props.children}</p>
      ) : (
        <p className="jev-muted" role="status">
          {props.children}
        </p>
      )}
    </div>
  );
}

/**
 * Money and data facts of Jev as plain label and value rows: who pays, the
 * free use, the price and the limits. Each fact stays on the page.
 */
export function JevFacts(props: {
  readonly label: string;
  readonly rows: readonly JevFact[];
}): React.ReactNode {
  return (
    <dl className="jev-facts" aria-label={props.label}>
      {props.rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
