import {
  DEVICE_STATIONS,
  type DeviceHistoryEntry,
  type DeviceHistoryState,
  type DeviceKind,
  type DeviceStationId,
  type DeviceView,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { DEVICES_MESSAGES, type DevicesWords } from "./devices-messages";

/**
 * How a device's facts read on the Devices page, in the Portal's language.
 * These helpers run while a page renders, after `LanguageScope` set the
 * language.
 */

type Tone = "ok" | "busy" | "warn" | "bad" | "muted";
/** A part of a strip: a tone, or `none` before the device had a record. */
type StripTone = Tone | "none";
type DeviceStatus = Readonly<{
  label: string;
  /** A second fact, or null when the label says it all. */
  reason: string | null;
  tone: Tone;
}>;

function words(): DevicesWords {
  return DEVICES_MESSAGES[portalLanguage()];
}

export function deviceStatus(device: DeviceView): DeviceStatus {
  const { connection, status, reasons } = words();
  switch (device.kind) {
    case "menu_screen":
      switch (device.connection.state) {
        case "connected":
          return { label: connection.connected, reason: null, tone: "ok" };
        case "offline":
          return {
            label: connection.offline,
            reason: reasons.savedCopy,
            tone: "warn",
          };
        default:
          return {
            label: status.notConnectedYet,
            reason: reasons.openScreenPage,
            tone: "warn",
          };
      }
    case "shop_mac":
      if (device.enrollment === "pending")
        return {
          label: status.waitingForInstall,
          reason: reasons.installNotFinished,
          tone: "muted",
        };
      switch (device.connection.state) {
        case "connected":
          return {
            label: connection.connected,
            reason: modelLabel(device.modelState),
            tone: "ok",
          };
        default:
          return {
            label: connection.offline,
            reason: reasons.fallbackVoice,
            tone: "warn",
          };
      }
    case "payment_terminal":
      if (device.blocked)
        return {
          label: status.cannotTakePayments,
          reason: reasons.assignmentRetired,
          tone: "bad",
        };
      if (device.credentialHealth !== "active")
        return {
          label: status.checkSquare,
          reason: credentialLabel(device.credentialHealth),
          tone: "bad",
        };
      return {
        label: status.managedBySquare,
        reason: device.simulated ? reasons.simulated : null,
        tone: "muted",
      };
    case "gateway":
      return gatewayStatus(device);
    case "kitchen_device":
      return kitchenStatus(device);
    default:
      return assertNever(device, "Unexpected device");
  }
}

function gatewayStatus(device: Variant<DeviceView, "gateway">): DeviceStatus {
  const { connection, status, reasons } = words();
  if (device.enrollment === "revoked")
    return {
      label: formatLifecycle("revoked"),
      reason: reasons.accessRemoved,
      tone: "muted",
    };
  if (device.enrollment === "pending")
    return {
      label: status.waitingForInstall,
      reason: reasons.installNotFinished,
      tone: "muted",
    };
  switch (device.connection.state) {
    case "connected":
      return device.versionIsCurrent
        ? {
            label: connection.connected,
            reason: reasons.devicesBehind(device.deviceCount),
            tone: "ok",
          }
        : {
            label: status.updateNeeded,
            reason: reasons.belowVersion,
            tone: "warn",
          };
    case "quiet":
      return {
        label: connection.quiet,
        reason: reasons.noRecentMessage,
        tone: "warn",
      };
    case "offline":
      return {
        label: connection.offline,
        reason: reasons.checkPower,
        tone: "bad",
      };
    default:
      return {
        label: status.notConnectedYet,
        reason: reasons.checkGatewayOn,
        tone: "warn",
      };
  }
}

/**
 * Why a device reports a fault or a warning: its own words when the person
 * may read them, else the code in words when Pantry knows it.
 */
function healthReason(device: KitchenDeviceView): string {
  const { reasons, facts } = words();
  if (device.faultText !== null) return facts.quoted(device.faultText);
  if (device.faultCode === null)
    return device.health === "warning"
      ? reasons.warningReported
      : reasons.faultReported;
  return (
    reasons.knownCode(device.faultCode) ?? reasons.faultCode(device.faultCode)
  );
}

function kitchenStatus(device: KitchenDeviceView): DeviceStatus {
  const { connection, health, status, reasons } = words();
  const { readiness } = device;
  // A warning does not stop work, but the row says it.
  const warning: DeviceStatus = {
    label: health.warning,
    reason: healthReason(device),
    tone: "warn",
  };
  switch (readiness.kind) {
    case "ready":
      return device.health === "warning"
        ? warning
        : { label: formatLifecycle("ready"), reason: null, tone: "ok" };
    case "not_applicable":
      return device.health === "warning"
        ? warning
        : { label: connection.connected, reason: null, tone: "muted" };
    case "busy":
      return { label: status.busy, reason: null, tone: "busy" };
    case "blocked":
      switch (readiness.reason) {
        case "pending":
          return {
            label: formatLifecycle("pending"),
            reason: null,
            tone: "warn",
          };
        case "restricted":
          return {
            label: status.restricted,
            reason: device.restrictReason ?? reasons.personRestricted,
            tone: "warn",
          };
        case "revoked":
          return {
            label: formatLifecycle("revoked"),
            reason: reasons.accessRemoved,
            tone: "muted",
          };
        case "fault":
          return {
            label: health.fault,
            reason: healthReason(device),
            tone: "bad",
          };
        case "paused":
          return {
            label: status.paused,
            reason: device.pauseConfirmed
              ? reasons.pauseConfirmed
              : reasons.pauseUnconfirmed,
            tone: "warn",
          };
        case "connection_lost":
          return device.work.state === "idle"
            ? {
                label: connection.unknown,
                reason: reasons.cannotHear(device.gatewayName),
                tone: "warn",
              }
            : {
                label: status.resultUnknown,
                reason: reasons.cannotHear(device.gatewayName),
                tone: "bad",
              };
        case "result_unknown":
          return {
            label: status.resultUnknown,
            reason: reasons.doNotRepeat,
            tone: "bad",
          };
        default:
          return assertNever(readiness.reason, "Unexpected value");
      }
    default:
      return assertNever(readiness, "Unexpected value");
  }
}

/** The one sentence that answers "can this device take the next task?". */
/** A device with no capability only reports. A camera has no reading. */
export function reportsOnly(device: KitchenDeviceView): boolean {
  return device.capabilities.length === 0 && device.hardware !== "camera";
}

export function kitchenAnswer(device: KitchenDeviceView): string {
  const { readiness } = device;
  const { answers } = words();
  if (readiness.kind !== "blocked") return answers[readiness.kind];
  return readiness.reason === "pending" && reportsOnly(device)
    ? answers.pendingSensor
    : answers[readiness.reason];
}

export function currentWork(device: DeviceView): string {
  if (device.kind !== "kitchen_device" || device.work.state === "idle")
    return "";
  return device.work.runRef === null
    ? device.work.label
    : `${device.work.label}, ${device.work.runRef}`;
}

export function credentialLabel(
  health: Variant<DeviceView, "payment_terminal">["credentialHealth"],
): string {
  return health === "active"
    ? formatLifecycle("active")
    : words().credential[health];
}

export function modelLabel(
  state: Variant<DeviceView, "shop_mac">["modelState"],
): string {
  const { speechModel, speechModelNotReported } = words();
  return state === null ? speechModelNotReported : speechModel[state];
}

/** A gateway or kitchen device's enrollment, as the drawer's facts show it. */
export function enrollmentLabel(
  enrollment: "pending" | "active" | "restricted" | "revoked",
): string {
  return enrollment === "restricted"
    ? words().status.restricted
    : formatLifecycle(enrollment);
}

export function lastHeard(device: DeviceView): string {
  const { connection: states, heard } = words();
  const { connection } = device;
  switch (connection.state) {
    case "connected":
    case "quiet":
    case "offline":
      return elapsed(connection.lastHeardAt);
    case "unknown":
      return connection.lastHeardAt === null
        ? heard.never
        : elapsed(connection.lastHeardAt);
    case "closed":
      return states.closed;
    case "never_connected":
      return heard.never;
    case "managed_by_provider":
      return heard.notTracked;
    default:
      return assertNever(connection, "Unexpected value");
  }
}

function elapsed(at: number): string {
  const { heard } = words();
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return heard.justNow;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return heard.minutesAgo(minutes);
  return dateTime(at);
}

export function dateTime(at: number): string {
  return new Date(at).toLocaleString(portalLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString(portalLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** A reading's name from the device, such as `oven_temp`, as a label. */
export function sampleName(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * A measured value with its unit: "220 °C", "64%", or a door's "Open". A door
 * reading is 1 or 0, so another value (a chart's axis mark) has no word.
 */
export function readingText(value: number, unit: string): string {
  if (unit === "open") {
    const { door } = words();
    return value === 1 ? door.open : value === 0 ? door.closed : "";
  }
  const rounded = Math.round(value * 10) / 10;
  return unit === "%" ? `${rounded}%` : `${rounded} ${unit}`;
}

/** A device's last 24 hours, with the start of the period. */
export type DeviceDay = Readonly<{ from: number; entry: DeviceHistoryEntry }>;

const HISTORY_TONE: Readonly<Record<DeviceHistoryState, Tone>> = {
  ok: "ok",
  fault: "bad",
  paused: "warn",
  offline: "muted",
};

/**
 * The spans of a device's last 24 hours, as the parts of a `StateStrip`. The
 * part before the device's record, from the period's start `from`, is empty.
 */
export function historyStrip(
  spans: DeviceHistoryEntry["spans"],
  from: number,
): readonly Readonly<{ from: number; to: number; tone: StripTone }>[] {
  const first = spans[0];
  const before =
    first !== undefined && first.from > from
      ? [{ from, to: first.from, tone: "none" as const }]
      : [];
  return [
    ...before,
    ...spans.map((span) => ({
      from: span.from,
      to: span.to,
      tone: HISTORY_TONE[span.state],
    })),
  ];
}

/**
 * The time that was not OK, in words: "Fault for 38 min · Paused for 2 h". A
 * device that is newer than the period starts with its time: "Since 01:37".
 */
export function historyLine(
  spans: DeviceHistoryEntry["spans"],
  from: number,
): string {
  const { history } = words();
  const first = spans[0];
  const since =
    first !== undefined && first.from > from
      ? [history.since(clockTime(first.from))]
      : [];
  const parts = (["fault", "paused", "offline"] as const).flatMap((state) => {
    const total = spans
      .filter((span) => span.state === state)
      .reduce((sum, span) => sum + (span.to - span.from), 0);
    return total < 60_000
      ? []
      : [history.stateFor(history.states[state], duration(total))];
  });
  return [...since, ...(parts.length === 0 ? [history.nothing] : parts)].join(
    " · ",
  );
}

function duration(milliseconds: number): string {
  const { history } = words();
  const minutes = Math.round(milliseconds / 60_000);
  return minutes < 60
    ? history.minutes(minutes)
    : history.hours(Math.round(minutes / 6) / 10);
}

export function kindLabel(kind: DeviceKind): string {
  return words().kinds[kind];
}

export function hardwareLabel(device: KitchenDeviceView): string {
  return device.hardware === "payment_terminal"
    ? kindLabel("payment_terminal")
    : words().hardware[device.hardware];
}

export function stationLabel(stationId: DeviceStationId | null): string {
  const { stations, noStation } = words();
  return stationId === null ? noStation : stations[stationId];
}

/** The stations, as the items of a station choice. */
export function stationItems(): readonly Readonly<{
  value: DeviceStationId;
  label: string;
}>[] {
  return DEVICE_STATIONS.map((station) => ({
    value: station.stationId,
    label: stationLabel(station.stationId),
  }));
}
