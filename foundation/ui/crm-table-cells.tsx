import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "./language";
import "./crm-table.css";

const MESSAGES = defineMessages({
  en: { notEnoughData: (label: string) => `${label}: not enough data` },
  ja: { notEnoughData: (label) => `${label}: データが足りません` },
});

export function CrmIdentity(props: {
  readonly label: string;
  readonly icon?: React.ReactNode;
}): React.ReactNode {
  return (
    <span className="crm-identity">
      <span className="crm-avatar" aria-hidden="true">
        {props.icon ?? props.label.slice(0, 1).toLocaleUpperCase()}
      </span>
      <span title={props.label}>{props.label}</span>
    </span>
  );
}
export function CrmTag(props: {
  readonly children: React.ReactNode;
  readonly tone?: "neutral" | "positive" | "warning" | "info" | "negative";
}): React.ReactNode {
  return (
    <span className="crm-tag" data-tone={props.tone ?? "neutral"}>
      {props.children}
    </span>
  );
}
export function CrmProgress(props: {
  readonly value: number;
  readonly label: string;
}): React.ReactNode {
  const value = Number.isFinite(props.value)
    ? Math.min(100, Math.max(0, props.value))
    : 0;
  return (
    <span className="crm-progress">
      <progress max={100} value={value} aria-label={props.label} />
      <span>{Math.round(value)}%</span>
    </span>
  );
}
/**
 * A bar for a share of a column: the fill is `fraction` of the cell (0 to 1)
 * and the text beside it is the value. A heat cell of a grid uses
 * `crmHeatBackground` instead.
 */
export function CrmBar(props: {
  readonly fraction: number;
  readonly children: React.ReactNode;
  /** `second` is the second series of a cell that compares two bars. */
  readonly tone?: "accent" | "second" | "positive" | "warning" | "negative";
}): React.ReactNode {
  const fraction = Number.isFinite(props.fraction)
    ? Math.min(1, Math.max(0, props.fraction))
    : 0;
  return (
    <span className="crm-bar" data-tone={props.tone ?? "accent"}>
      <span className="crm-bar-track" aria-hidden="true">
        <span
          className="crm-bar-fill"
          style={{ inlineSize: `${(fraction * 100).toFixed(1)}%` }}
        />
      </span>
      <span className="crm-bar-value">{props.children}</span>
    </span>
  );
}

/**
 * The fill of a heat cell: the chart accent at a strength from `fraction`
 * (0 to 1), so that a larger value reads darker. Zero gives no fill.
 */
export function crmHeatBackground(fraction: number): string | undefined {
  if (!Number.isFinite(fraction) || fraction <= 0) return undefined;
  const strength = Math.round(18 + 82 * Math.min(1, fraction));
  return `color-mix(in oklab, var(--pantry-chart-accent) ${strength}%, transparent)`;
}

export function CrmSparkline(props: {
  readonly values: readonly number[];
  readonly label: string;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const values = props.values.filter(Number.isFinite);
  if (values.length < 2)
    return <span aria-label={messages.notEnoughData(props.label)}>—</span>;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const points: string[] = [];
  for (const [index, value] of values.entries())
    points.push(
      `${2 + (index / (values.length - 1)) * 86},${22 - ((value - min) / range) * 20}`,
    );
  return (
    <svg
      className="crm-trend"
      viewBox="0 0 90 24"
      role="img"
      aria-label={props.label}
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
