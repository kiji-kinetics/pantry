import type { Env } from "@kiji-kinetics/kernel/env";
import { Type } from "typebox";
import {
  listEventWatches,
  MAX_PERSON_WATCHES,
  MAX_WATCH_WAKES_A_DAY,
  WATCH_EVENT_KINDS,
} from "./event-watch";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  type ReadContext,
} from "./read";

/** The event watches of the person who asks, from each of their chats. */
export const eventWatchesRead = defineRead({
  id: "event_watches.read",
  title: { en: "Event watches", ja: "お知らせの設定" },
  description:
    "Read the event watches of the person who asks: for which event and record Pantry wakes a chat, until when, how often in one day, and the wakes of today. once means that the first wake ends the watch. If wakesToday is maxPerDay, more events today wake nobody. To start a watch, call event_watch. To end one, call event_watch_stop with its watchId.",
  words: {
    en: "what do you watch, which alerts did I ask for, what will you tell me about, my notifications from you, will you tell me when, which watches run",
    ja: "何を見張っていますか、どのお知らせを頼みましたか、何が起きたら教えてくれますか、設定したお知らせ、見張りの一覧",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "event_watch", id: null }),
  view: Type.Object({
    ...boundedList(
      "watches",
      Type.Object({
        watchId: RECORD_ID,
        event: oneOf(WATCH_EVENT_KINDS),
        recordId: orNull(RECORD_ID),
        once: Type.Boolean(),
        maxPerDay: Type.Integer({
          minimum: 1,
          maximum: MAX_WATCH_WAKES_A_DAY,
        }),
        wakesToday: Type.Integer({
          minimum: 0,
          maximum: MAX_WATCH_WAKES_A_DAY,
        }),
        startedAt: ISO_TIME,
        until: ISO_TIME,
        lastWakeAt: orNull(ISO_TIME),
      }),
      MAX_PERSON_WATCHES,
    ),
  }),
  run: async ({ scope, member, now }: ReadContext<Env>) => {
    const watches = await listEventWatches(
      scope.database,
      scope.organisationId,
      member.personId,
      now,
    );
    return {
      kind: "found",
      view: {
        watches: watches.map((watch) => ({
          watchId: watch.watchId,
          event: watch.event,
          recordId: watch.subjectId,
          once: watch.once,
          maxPerDay: watch.maxPerDay,
          wakesToday: watch.wakesToday,
          startedAt: isoTime(watch.createdAt),
          until: isoTime(watch.expiresAt),
          lastWakeAt: isoTimeOrNull(watch.lastWakeAt),
        })),
        more: false,
      },
    };
  },
});
