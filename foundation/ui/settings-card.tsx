import React from "react";
import { LevelBar } from "./charts";
import "./settings-card.css";

export function SettingsCard(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactElement {
  return <div className="pantry-settings-card">{props.children}</div>;
}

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
  id?: string;
  label: string;
  labelFor?: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
}>;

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
        <div key={row.id ?? row.label}>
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

export const NEAR_LIMIT_SHARE = 0.8;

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
  percent: number;
  amount: string;
}>;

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
