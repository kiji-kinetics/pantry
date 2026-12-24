import React from "react";
import { LevelBar } from "./charts";
import "./settings-card.css";

/*
 * The card of a Settings page: one frame for one subject. It holds facts as
 * label and value rows (`SettingsFacts`), rows with a control at the end
 * (`SettingsRow`), or both. The lists of the other Settings pages have the
 * same frame.
 */
export function SettingsCard(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactElement {
  return <div className="pantry-settings-card">{props.children}</div>;
}

/** A card, or some cards, below the name of their subject. */
export function SettingsGroup(
  props: Readonly<{ title: string; children: React.ReactNode }>,
): React.ReactElement {
  const titleId = React.useId();
  return (
    <section className="pantry-settings-group" aria-labelledby={titleId}>
      <h2 id={titleId}>{props.title}</h2>
      {props.children}
    </section>
  );
}

export type SettingsFact = Readonly<{
  label: string;
  /** The id of the field in `value` that the label names. */
  labelFor?: string;
  value: React.ReactNode;
  /** A second line below the value, in muted text. */
  note?: React.ReactNode;
  /** A button or a link at the end of the row. */
  action?: React.ReactNode;
}>;

/**
 * Facts as label and value rows, with a line between two rows. `inset` is for
 * the facts inside a `SettingsRow`: no line and no padding of their own.
 */
export function SettingsFacts(
  props: Readonly<{
    label: string;
    rows: readonly SettingsFact[];
    inset?: boolean;
  }>,
): React.ReactElement {
  return (
    <dl
      className="pantry-settings-facts"
      data-inset={props.inset === true ? "" : undefined}
      aria-label={props.label}
    >
      {props.rows.map((row) => (
        <div key={row.label}>
          <dt>
            {row.labelFor === undefined ? (
              row.label
            ) : (
              <label htmlFor={row.labelFor}>{row.label}</label>
            )}
          </dt>
          <dd>
            {row.value}
            {row.note === undefined || row.note === null ? null : (
              <span className="pantry-settings-note">{row.note}</span>
            )}
          </dd>
          {row.action === undefined || row.action === null ? null : (
            <dd className="pantry-settings-action">{row.action}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** From this share of its limit, an amount is near the limit. */
export const NEAR_LIMIT_SHARE = 0.8;

/**
 * An amount against its limit: the words, and a bar below them. The bar shows
 * the used part, or the part that is left when the words name that one.
 */
export function SettingsAmount(
  props: Readonly<{
    used: number;
    limit: number;
    bar?: "used" | "left";
    children: React.ReactNode;
  }>,
): React.ReactElement {
  const share = props.limit > 0 ? props.used / props.limit : 0;
  return (
    <span className="pantry-settings-amount">
      <span>{props.children}</span>
      <LevelBar
        share={props.bar === "left" ? 1 - share : share}
        mark={null}
        tone={share >= 1 ? "bad" : share >= NEAR_LIMIT_SHARE ? "accent" : "ok"}
      />
    </span>
  );
}

type SettingsShare = Readonly<{
  id: string;
  name: string;
  /** The part of the whole, from 0 to 100. */
  percent: number;
  /** The words beside the name, such as the percentage. */
  amount: string;
}>;

/** The parts of a whole, each with its name, its words and a bar. */
export function SettingsShares(
  props: Readonly<{ label: string; parts: readonly SettingsShare[] }>,
): React.ReactElement {
  return (
    <ul className="pantry-settings-shares" aria-label={props.label}>
      {props.parts.map((part) => (
        <li key={part.id}>
          <span>{part.name}</span>
          <span>{part.amount}</span>
          <LevelBar share={part.percent / 100} mark={null} tone="accent" />
        </li>
      ))}
    </ul>
  );
}

/**
 * One setting: its name and what it does at the start, its control at the
 * end, and its details below.
 */
export function SettingsRow(
  props: Readonly<{
    title: string;
    titleId: string;
    description: React.ReactNode;
    descriptionId?: string;
    control: React.ReactNode;
    children?: React.ReactNode;
  }>,
): React.ReactElement {
  return (
    <div className="pantry-settings-row">
      <div className="pantry-settings-row-head">
        <div>
          <h3 id={props.titleId}>{props.title}</h3>
          <p id={props.descriptionId}>{props.description}</p>
        </div>
        <div className="pantry-settings-control">{props.control}</div>
      </div>
      {props.children}
    </div>
  );
}
