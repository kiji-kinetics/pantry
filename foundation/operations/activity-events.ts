import type { ReadContext } from "./read";

/**
 * What happened in the areas, for the activity (FND-12). A store that already
 * says what happened, when and by whom stays the only record: the activity reads
 * it when a person asks and writes no copy. The engine's signed receipts, the
 * device alarms and the runs of the schedules are such stores.
 *
 * An event holds ids and states, and no text of a record. `readWith` names the
 * tool that reads the record itself.
 */
const EVENT_AUTHORS = [
  "person",
  "app",
  "provider",
  "device",
  "schedule",
] as const;
export type EventAuthor = (typeof EVENT_AUTHORS)[number];

export type ActivityEvent = Readonly<{
  eventId: string;
  at: number;
  by: EventAuthor;
  /** The person whom the store names, or null. */
  personId: string | null;
  /** What happened, for example `offer.updated` or `device_alarm.closed`. */
  event: string;
  subject: Readonly<{ type: string; id: string }>;
  readWith: string | null;
  /** The receipt of a change that a line of the activity can name too. */
  receiptId: string | null;
}>;

type ActivityEventQuery = Readonly<{
  /** Milliseconds: at or after `from`, before `to`. */
  from: number;
  to: number;
  limit: number;
  /** Only the events of one type of record, or of one record. */
  subject: Readonly<{ type: string; id: string | null }> | null;
  /** Only what this person did. */
  personId: string | null;
}>;

type ActivityEvents = Readonly<{
  /** The newest first, at most `limit`. */
  events: readonly ActivityEvent[];
  /** True when the limit left out older events that the member may read. */
  more: boolean;
}>;

/**
 * The events of one store. It gives only what the page of the member shows, and
 * null when the store did not answer. An event that the member may not read is
 * not in the answer and does not make `more` true.
 */
export type ActivityEventSource<Bindings> = Readonly<{
  /** What the source tells about, in words for an agent that lacks it. */
  about: string;
  read: (
    context: ReadContext<Bindings>,
    query: ActivityEventQuery,
  ) => Promise<ActivityEvents | null>;
}>;

export const NO_ACTIVITY_EVENTS: ActivityEvents = { events: [], more: false };

/** Each source beside the others; one that fails is named and hides no other. */
export async function readActivityEvents<Bindings>(
  sources: readonly ActivityEventSource<Bindings>[],
  context: ReadContext<Bindings>,
  query: ActivityEventQuery,
): Promise<ActivityEvents & Readonly<{ notRead: readonly string[] }>> {
  const answers = await Promise.all(
    sources.map(async ({ about, read }) => ({
      about,
      answer: await read(context, query).catch(() => null),
    })),
  );
  const found = answers.flatMap(({ answer }) =>
    answer === null ? [] : [answer],
  );
  return {
    events: found
      .flatMap(({ events }) => events)
      .sort((left, right) => right.at - left.at),
    more: found.some(({ more }) => more),
    notRead: answers.flatMap(({ about, answer }) =>
      answer === null ? [about] : [],
    ),
  };
}
