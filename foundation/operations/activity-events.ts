import type { ReadContext } from "./read";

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
  personId: string | null;
  event: string;
  subject: Readonly<{ type: string; id: string }>;
  readWith: string | null;
  receiptId: string | null;
}>;

type ActivityEventQuery = Readonly<{
  from: number;
  to: number;
  limit: number;
  subject: Readonly<{ type: string; id: string | null }> | null;
  personId: string | null;
}>;

type ActivityEvents = Readonly<{
  events: readonly ActivityEvent[];
  more: boolean;
}>;

export type ActivityEventSource<Bindings> = Readonly<{
  about: string;
  read: (
    context: ReadContext<Bindings>,
    query: ActivityEventQuery,
  ) => Promise<ActivityEvents | null>;
}>;

export const NO_ACTIVITY_EVENTS: ActivityEvents = { events: [], more: false };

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
