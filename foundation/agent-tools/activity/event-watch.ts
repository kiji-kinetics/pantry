import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  MAX_WATCH_DAYS,
  MAX_WATCH_WAKES_A_DAY,
  WATCH_DAYS,
  WATCH_EVENT_KINDS,
  WATCH_WAKES_A_DAY,
  type WatchEventKind,
} from "@kiji-kinetics/operations/event-watch";
import { isRecord } from "@kiji-kinetics/std";
import { defineToolFamily, jsonSchema } from "../define-tool";
import { ProposalArgumentError } from "../errors";
import { uncheckedEffect } from "../tool-effect";

/**
 * The event watches of a private chat (FND-12): Pantry wakes the chat when
 * something happens, so an agent needs no poll and no schedule. The list of
 * the watches is the read `event_watches.read`.
 */

export type EventWatchRequest = Readonly<{
  event: WatchEventKind;
  recordId: string | null;
  once: boolean;
  maxPerDay: number;
  days: number;
}>;

export type EventWatchResult = Readonly<{
  kind: "event_watch_started";
  receiptId: string;
  watchId: string;
  event: WatchEventKind;
  recordId: string | null;
  once: boolean;
  maxPerDay: number;
  /** The watch ends at this ISO time. */
  until: string;
  detail: string;
}>;

export type EventWatchStopResult = Readonly<{
  kind: "event_watch_stopped";
  receiptId: string;
  watchId: string;
}>;

/** What a turn gives to the watch tools. */
export type EventWatchToolServices = {
  readonly watchEvent: (
    request: EventWatchRequest,
  ) => Promise<EventWatchResult>;
  readonly stopEventWatch: (watchId: string) => Promise<EventWatchStopResult>;
};

const defineWatchTool = defineToolFamily<EventWatchToolServices>()("watches");

const MAX_ID_CHARS = 600;

export const eventWatch = defineWatchTool({
  name: "event_watch",
  description:
    "Watch for an event: Pantry then wakes this chat, you get a new turn, and you tell the person what happened. Use it when the person says tell me when, let me know if, or wants to hear about an alarm, a declined payment, the end of a robot check or an answer to a step that waits. Do not poll and do not plan a schedule for these events. " +
    "It works in a Portal chat of the person or a Slack direct message, for the person who asks. The same event and record in the same chat renews the watch. Tell the person what you watch, until when, and the limit of wakes in a day. To list the watches, call event_watches_read; to end one, call event_watch_stop. Call it directly, outside Code Mode.",
  search: {
    en: "tell me when it happens, let me know if, notify me, alert me when the alarm clears, warn me, wake me, ping me when a payment fails, when the check is finished, when somebody approves, keep an eye on, subscribe to an event",
    ja: "起きたら教えて、知らせて、通知して、アラームが解除されたら教えて、警報が鳴ったら連絡して、支払いが失敗したら知らせて、終わったら教えて、承認されたら教えて、見張って、監視して",
  },
  input: jsonSchema({
    type: "object",
    properties: {
      event: {
        type: "string",
        enum: [...WATCH_EVENT_KINDS],
        description:
          "device_alarm.opened and device_alarm.closed: an alarm of a device, such as a warm fridge or a door that stays open. payment.declined: a customer's payment. physics_job.ended: a robot check that runs on the server. decision.answered: a step that waited for a person (its id starts with dec_).",
      },
      recordId: textLimit({
        type: ["string", "null"],
        maxLength: MAX_ID_CHARS,
        description:
          "Only this record: the deviceId of device_read, the jobId of physics_jobs_read or the id of the decision. null: each one. For payment.declined it is null.",
      }),
      once: {
        type: ["boolean", "null"],
        description:
          "true: the first wake ends the watch, for example tell me when the alarm clears. null or false: it wakes each time.",
      },
      maxPerDay: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: MAX_WATCH_WAKES_A_DAY,
        description: `The most wakes in one day. The default is ${WATCH_WAKES_A_DAY}. One wake can report more than one event.`,
      },
      days: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: MAX_WATCH_DAYS,
        description: `The watch ends after this many days. The default is ${WATCH_DAYS}.`,
      },
    },
    required: ["event", "recordId", "once", "maxPerDay", "days"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseEventWatchArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "A watch is named by its chat, its event and its record, so a repeated call renews the same watch.",
  },
  selection: { kind: "turn", flag: "permissionRequest" },
  directOnly: true,
  unavailable: "Event watches are unavailable",
  prepare: ({ watchEvent }) =>
    watchEvent === undefined
      ? undefined
      : async (request) => uncheckedEffect(() => watchEvent(request)),
});

export const eventWatchStop = defineWatchTool({
  name: "event_watch_stop",
  description:
    "End an event watch of the person who asks, so that Pantry no longer wakes the chat for it. Give the watchId of event_watches_read or of the message that woke you. Use it when the person wants no more of these messages. Call it directly, outside Code Mode.",
  search: {
    en: "stop telling me, stop the alerts, no more messages about this, unsubscribe, cancel the watch, stop watching",
    ja: "もう知らせないで、通知を止めて、見張りをやめて、連絡はもう不要、監視を解除",
  },
  input: jsonSchema({
    type: "object",
    properties: {
      watchId: textLimit({
        type: "string",
        minLength: 1,
        maxLength: MAX_ID_CHARS,
        description: "The watch, wch_ and 32 characters.",
      }),
    },
    required: ["watchId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseEventWatchStopArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason: "A watch ends one time. A repeated call finds no watch to end.",
  },
  selection: { kind: "turn", flag: "permissionRequest" },
  directOnly: true,
  unavailable: "Event watches are unavailable",
  prepare: ({ stopEventWatch }) =>
    stopEventWatch === undefined
      ? undefined
      : async (watchId) => uncheckedEffect(() => stopEventWatch(watchId)),
});

const ARGUMENT_NAMES = new Set([
  "event",
  "recordId",
  "once",
  "maxPerDay",
  "days",
]);

function parseEventWatchArgs(input: unknown): EventWatchRequest {
  if (
    !isRecord(input) ||
    Object.keys(input).some((name) => !ARGUMENT_NAMES.has(name))
  )
    throw new TypeError("event_watch arguments are invalid");
  const event = WATCH_EVENT_KINDS.find((kind) => kind === input.event);
  if (event === undefined)
    throw new ProposalArgumentError(
      `event must be one of ${WATCH_EVENT_KINDS.join(", ")}. Nothing is watched.`,
    );
  const recordId = input.recordId ?? null;
  if (
    recordId !== null &&
    (typeof recordId !== "string" || recordId.length === 0)
  )
    throw new ProposalArgumentError(
      "recordId must be one id from an earlier result, or null. Nothing is watched.",
    );
  const once = input.once ?? false;
  if (typeof once !== "boolean")
    throw new ProposalArgumentError(
      "once must be true, false or null. Nothing is watched.",
    );
  return {
    event,
    recordId,
    once,
    maxPerDay: wholeNumber(
      input.maxPerDay ?? WATCH_WAKES_A_DAY,
      "maxPerDay",
      MAX_WATCH_WAKES_A_DAY,
    ),
    days: wholeNumber(input.days ?? WATCH_DAYS, "days", MAX_WATCH_DAYS),
  };
}

function wholeNumber(value: unknown, field: string, maximum: number): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  )
    throw new ProposalArgumentError(
      `${field} must be a whole number from 1 to ${maximum}, or null. Nothing is watched.`,
    );
  return value;
}

function parseEventWatchStopArgs(input: unknown): string {
  if (
    !isRecord(input) ||
    typeof input.watchId !== "string" ||
    input.watchId.length === 0
  )
    throw new TypeError("event_watch_stop needs a watchId");
  return input.watchId;
}
