import React from "react";
import {
  SENSOR_LIMIT_COUNT,
  type KitchenDeviceView,
  type SensorLimit,
  type SensorLimits,
} from "@kiji-kinetics/control-api";

import { Button } from "@kiji-kinetics/ui/index";
import type { DeviceTools } from "./drawer";
import { readingText, sampleName } from "./status";

/**
 * The limits of a device that only reports, such as a sensor (Plan 150): a
 * reading past a limit for its minutes is a fault. A person with the admin
 * role changes them here, in place, and the device's gateway judges them.
 */

/** A measure that a limit can name. The unit `open` marks a door. */
export type LimitMeasure = Readonly<{ name: string; unit: string }>;

const DOOR_UNIT = "open";
const NO_LIMITS: SensorLimits = { limits: [], doorOpenMinutes: null };

type Words = DeviceTools["words"]["limits"];
type Side = SensorLimit["side"];

/** A device with no capability only reports. A camera has no reading. */
export function takesLimits(device: KitchenDeviceView): boolean {
  return (
    device.capabilities.length === 0 &&
    device.hardware !== "camera" &&
    (device.enrollment === "active" || device.enrollment === "restricted")
  );
}

export function LimitsSection(
  props: Readonly<{
    tools: DeviceTools;
    device: KitchenDeviceView;
    /** The measures of the device's readings, the most important first. */
    measures: readonly LimitMeasure[];
  }>,
): React.ReactNode {
  const { tools, device } = props;
  const words = tools.words.limits;
  const [editing, setEditing] = React.useState(false);
  const limits = device.limits ?? NO_LIMITS;
  // A limit can name a measure that sent no reading yet.
  const measures = [
    ...props.measures,
    ...limits.limits
      .filter((limit) =>
        props.measures.every((measure) => measure.name !== limit.measure),
      )
      .map((limit) => ({ name: limit.measure, unit: "" })),
  ].filter(
    (measure, index, all) =>
      all.findIndex((other) => other.name === measure.name) === index,
  );
  if (measures.length === 0 && limits.doorOpenMinutes === null) return null;
  if (editing)
    return (
      <LimitsForm
        tools={tools}
        limits={limits}
        measures={measures}
        close={() => setEditing(false)}
      />
    );
  const lines = limitLines(limits, measures, words);
  return (
    <section className="devices-section">
      <h3>{words.title}</h3>
      {lines.length === 0 ? (
        <p>{words.none}</p>
      ) : (
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {lines.length > 0 && !device.limitsInForce ? (
        <p>{words.notInForce}</p>
      ) : null}
      <div className="devices-panel-actions">
        <Button
          variant="secondary"
          onClick={tools.gate("setLimits", "admin", () => setEditing(true))}
        >
          {words.change}
        </Button>
      </div>
    </section>
  );
}

/** Each limit as one line: "Fridge: above 10 °C for 15 min". */
function limitLines(
  limits: SensorLimits,
  measures: readonly LimitMeasure[],
  words: Words,
): readonly string[] {
  const unitOf = (name: string): string =>
    measures.find((measure) => measure.name === name)?.unit ?? "";
  return [
    ...limits.limits.map((limit) =>
      words[limit.side](
        sampleName(limit.measure),
        valueText(limit.value, unitOf(limit.measure)),
        words.wait(limit.minutes),
      ),
    ),
    ...(limits.doorOpenMinutes === null
      ? []
      : [words.door(words.wait(limits.doorOpenMinutes))]),
  ];
}

function valueText(value: number, unit: string): string {
  return unit === "" ? String(value) : readingText(value, unit);
}

/** What a person typed for one side of one measure. Empty: no limit. */
type Entry = Readonly<{ value: string; minutes: string }>;

function entryKey(measure: string, side: Side): string {
  return `${side}:${measure}`;
}

function LimitsForm(
  props: Readonly<{
    tools: DeviceTools;
    limits: SensorLimits;
    measures: readonly LimitMeasure[];
    close: () => void;
  }>,
): React.ReactNode {
  const { tools, limits } = props;
  const words = tools.words.limits;
  const readings = props.measures.filter(
    (measure) => measure.unit !== DOOR_UNIT,
  );
  const hasDoor =
    readings.length < props.measures.length || limits.doorOpenMinutes !== null;
  const [entries, setEntries] = React.useState<Readonly<Record<string, Entry>>>(
    () =>
      Object.fromEntries(
        limits.limits.map((limit) => [
          entryKey(limit.measure, limit.side),
          { value: String(limit.value), minutes: String(limit.minutes) },
        ]),
      ),
  );
  const [door, setDoor] = React.useState(
    limits.doorOpenMinutes === null ? "" : String(limits.doorOpenMinutes),
  );
  const [problem, setProblem] = React.useState<string | null>(null);
  const entryOf = (key: string): Entry =>
    entries[key] ?? { value: "", minutes: "" };
  const change = (key: string, part: Partial<Entry>): void => {
    setEntries({ ...entries, [key]: { ...entryOf(key), ...part } });
  };
  const save = async (): Promise<void> => {
    const next = limitsOf(readings, entryOf, hasDoor ? door : "");
    if (next === null) return setProblem(words.invalid);
    if (next.limits.length > SENSOR_LIMIT_COUNT)
      return setProblem(words.tooMany(SENSOR_LIMIT_COUNT));
    setProblem(null);
    if (!(await tools.send("limits", next))) return;
    tools.changed(words.saved);
    props.close();
  };
  const sides: readonly Readonly<{ side: Side; label: string }>[] = [
    { side: "above", label: words.aboveLabel },
    { side: "below", label: words.belowLabel },
  ];
  return (
    <form
      className="devices-section"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>{words.title}</h3>
      {readings.map((measure) => (
        <fieldset key={measure.name} className="devices-limit">
          <legend>{sampleName(measure.name)}</legend>
          {sides.map(({ side, label }) => {
            const key = entryKey(measure.name, side);
            const name = sampleName(measure.name);
            return (
              <div key={side} className="devices-limit-row">
                <span>{label}</span>
                <input
                  inputMode="decimal"
                  aria-label={words.valueOf(name, label)}
                  value={entryOf(key).value}
                  onChange={(event) =>
                    change(key, { value: event.target.value })
                  }
                />
                <span>{measure.unit}</span>
                <span>{words.forLabel}</span>
                <input
                  inputMode="decimal"
                  aria-label={words.minutesOf(name, label)}
                  value={entryOf(key).minutes}
                  onChange={(event) =>
                    change(key, { minutes: event.target.value })
                  }
                />
                <span>{words.minutesLabel}</span>
              </div>
            );
          })}
        </fieldset>
      ))}
      {hasDoor ? (
        <div className="devices-limit-row devices-limit-door">
          <span>{words.doorLabel}</span>
          <span>{words.forLabel}</span>
          <input
            inputMode="decimal"
            aria-label={words.minutesOf(words.doorLabel, words.forLabel)}
            value={door}
            onChange={(event) => setDoor(event.target.value)}
          />
          <span>{words.minutesLabel}</span>
        </div>
      ) : null}
      {problem === null ? null : (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      <div className="devices-panel-actions">
        <Button variant="secondary" onClick={props.close}>
          {tools.words.cancel}
        </Button>
        <Button variant="primary" type="submit" disabled={tools.busy}>
          {words.saveLimits}
        </Button>
      </div>
    </form>
  );
}

/** A typed number, or null when the text is not one. Empty text is null too. */
function numberOf(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * The limits of the form, or null when a filled field is not a number. A
 * side with no value has no limit; a limit with no minutes judges each
 * reading.
 */
function limitsOf(
  measures: readonly LimitMeasure[],
  entryOf: (key: string) => Entry,
  door: string,
): SensorLimits | null {
  const limits: SensorLimit[] = [];
  for (const measure of measures)
    for (const side of ["above", "below"] as const) {
      const entry = entryOf(entryKey(measure.name, side));
      if (entry.value.trim() === "") continue;
      const value = numberOf(entry.value);
      const minutes = entry.minutes.trim() === "" ? 0 : numberOf(entry.minutes);
      if (value === null || minutes === null || minutes < 0) return null;
      limits.push({ measure: measure.name, side, value, minutes });
    }
  if (door.trim() === "") return { limits, doorOpenMinutes: null };
  const doorOpenMinutes = numberOf(door);
  return doorOpenMinutes === null || doorOpenMinutes < 0
    ? null
    : { limits, doorOpenMinutes };
}
