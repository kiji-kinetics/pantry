import { shopLocalTime, shopMinuteText } from "@kiji-kinetics/control-api";

import type { DeviceRecord } from "./store";

type WatchAlertKind = "device_fault" | "device_warning";

export type WatchAlert = Readonly<{
  kind: WatchAlertKind;
  text: string;
  closedText: string;
  pastText: (when: string) => string;
}>;

export function watchAlertOf(device: DeviceRecord): WatchAlert | null {
  if (device.enrollment === "pending" || device.enrollment === "revoked")
    return null;
  const name = device.name;
  if (device.health === "fault") {
    const words = faultWords(device.faultCode);
    return {
      kind: "device_fault",
      text: `${name} reports a fault${words}. Check it in the shop.`,
      closedText: `${name} no longer reports a fault.`,
      pastText: (when) =>
        `${name} reported a fault${words}. ${when} Check it in the shop.`,
    };
  }
  if (device.health !== "warning") return null;
  switch (device.faultCode) {
    case "OFFLINE":
      return {
        kind: "device_warning",
        text: `${name} is offline, so Kiji Pantry gets no reading from it. Check its power and its network.`,
        closedText: `${name} sends readings again.`,
        pastText: (when) =>
          `${name} was offline, so Kiji Pantry got no reading from it. ${when}`,
      };
    case "SILENT":
      return {
        kind: "device_warning",
        text: `${name} sends no reading. Check its power, its probe and its network.`,
        closedText: `${name} sends readings again.`,
        pastText: (when) => `${name} sent no reading. ${when}`,
      };
    case "BATTERY_LOW":
      return {
        kind: "device_warning",
        text: `The battery of ${name} is low. Replace it soon.`,
        closedText: `${name} no longer reports a low battery.`,
        pastText: (when) => `The battery of ${name} was low. ${when}`,
      };
    default: {
      const words = device.faultCode === null ? "" : ` (${device.faultCode})`;
      return {
        kind: "device_warning",
        text: `${name} reports a warning${words}.`,
        closedText: `${name} no longer reports a warning.`,
        pastText: (when) => `${name} reported a warning${words}. ${when}`,
      };
    }
  }
}

export function faultWords(code: string | null): string {
  switch (code) {
    case null:
      return "";
    case "ABOVE_LIMIT":
      return ": a reading above its limit";
    case "BELOW_LIMIT":
      return ": a reading below its limit";
    case "DOOR_OPEN":
      return ": a door open for too long";
    default:
      return ` (${code})`;
  }
}

export type CardClock = Readonly<{ timeZone: string | null; now: number }>;

export function startedWords(clock: CardClock, startedAt: number): string {
  return clock.timeZone === null
    ? `It started ${durationText(clock.now - startedAt)} ago.`
    : `It started at ${momentText(clock.timeZone, startedAt)}.`;
}

export function endedWords(clock: CardClock, endedAt: number): string {
  return clock.timeZone === null
    ? `It ended ${durationText(clock.now - endedAt)} ago.`
    : `It ended at ${momentText(clock.timeZone, endedAt)}.`;
}

export function lastedWords(
  clock: CardClock,
  startedAt: number,
  endedAt: number,
): string {
  const { timeZone } = clock;
  const lasted =
    timeZone === null
      ? `It lasted ${durationText(endedAt - startedAt)} and ended ${durationText(clock.now - endedAt)} ago.`
      : `It lasted from ${momentText(timeZone, startedAt)} to ${momentText(timeZone, endedAt)}.`;
  return `${lasted} Kiji Pantry could not tell you at that time.`;
}

function momentText(timeZone: string, at: number): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(at);
  return `${shopMinuteText(shopLocalTime(timeZone, at).minute)} on ${day}`;
}

function durationText(durationMs: number): string {
  const minutes = Math.max(1, Math.round(durationMs / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [
    ...(hours > 0 ? [`${hours} h`] : []),
    ...(rest > 0 ? [`${rest} min`] : []),
  ].join(" ");
}
