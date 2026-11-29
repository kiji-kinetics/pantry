import React from "react";
import type { BakeHandRecordView } from "@purin-labs/kitchen-control-api";

import { useMutation } from "@purin-labs/ui/index";
import { newestRecords, type HandBakeWrite } from "./hand-bake-rows";
import { endIsUnknown, refusalText, saveHandBake } from "./requests";

/**
 * The hand bakes of the Bake tab: one write for each record at a time. A
 * write whose end nobody knows is kept, so that "Try again" sends the same
 * record and the same revision. A count that the person changes goes out as
 * one correction, a moment after the last press, or when the page hides.
 */

/** A correction waits this long after the last press on − or +. */
const COUNT_PAUSE_MS = 1_500;
const MAX_PIECES = 10_000;

/** The words for a write that got no answer. It is not known as not saved. */
export const UNKNOWN_END =
  "Pantry does not know yet if this was saved. Try again: it counts one time.";

export type HandBakes = Readonly<{
  /** Each record in its newest form. */
  records: readonly BakeHandRecordView[];
  unknown: ReadonlyMap<string, HandBakeWrite>;
  running: (recordId: string) => boolean;
  /** Why the last write of the record failed. */
  problem: (
    recordId: string,
  ) => Readonly<{ text: string; unknown: boolean }> | null;
  /** Sends a write. True when the Platform took it. */
  send: (write: HandBakeWrite) => Promise<boolean>;
  /** The count that the person gives now, before it is sent. */
  counts: ReadonlyMap<string, number>;
  count: (record: BakeHandRecordView, by: 1 | -1) => void;
  undo: (record: BakeHandRecordView) => void;
}>;

export function useHandBakes(
  organisationId: string,
  boardRecords: readonly BakeHandRecordView[],
  reload: () => Promise<void>,
): HandBakes {
  const [answers, setAnswers] = React.useState<
    ReadonlyMap<string, BakeHandRecordView>
  >(() => new Map());
  const [unknown, setUnknown] = React.useState<
    ReadonlyMap<string, HandBakeWrite>
  >(() => new Map());
  const [counts, setCounts] = React.useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const save = useMutation(
    (write: HandBakeWrite, idempotencyKey: string) =>
      saveHandBake(
        organisationId,
        write.recordId,
        write.input,
        idempotencyKey,
      ).then((record) => {
        setAnswers((current) => withEntry(current, record.recordId, record));
        return record;
      }),
    () => {
      // The answer is on screen already, so the row does not wait for this.
      void reload();
    },
  );
  const records = React.useMemo(
    () => newestRecords(boardRecords, answers),
    [boardRecords, answers],
  );
  // What the timers and the page events read, as it is when they run.
  const now = React.useRef({ records, counts, save });
  now.current = { records, counts, save };
  const timers = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const setCount = React.useCallback(
    (recordId: string, count: number | null) => {
      const next =
        count === null
          ? withoutEntry(now.current.counts, recordId)
          : withEntry(now.current.counts, recordId, count);
      now.current = { ...now.current, counts: next };
      setCounts(next);
    },
    [],
  );

  const send = React.useCallback(
    async (write: HandBakeWrite): Promise<boolean> => {
      setUnknown((current) => withoutEntry(current, write.recordId));
      const outcome = await now.current.save.run(write.recordId, write);
      if (outcome.kind === "failed" && endIsUnknown(outcome.error))
        setUnknown((current) => withEntry(current, write.recordId, write));
      return outcome.kind === "done";
    },
    [],
  );

  const sendCount = React.useCallback(
    async (recordId: string): Promise<void> => {
      clearTimeout(timers.current.get(recordId));
      timers.current.delete(recordId);
      const count = now.current.counts.get(recordId);
      const record = now.current.records.find(
        (item) => item.recordId === recordId,
      );
      if (count === undefined || record === undefined) return;
      // A write of this record runs. Its end sends the count that is here then.
      if (now.current.save.state(recordId).kind === "running") return;
      if (count === record.goodPieces) {
        setCount(recordId, null);
        return;
      }
      const taken = await send({
        recordId,
        input: {
          action: "correct",
          revision: record.revision,
          goodPieces: count,
        },
      });
      const latest = now.current.counts.get(recordId);
      if (!taken || latest === undefined || latest === count) {
        // Saved, or the row shows the reason with the count of the Platform.
        setCount(recordId, null);
        return;
      }
      timers.current.set(
        recordId,
        setTimeout(() => void sendCount(recordId), COUNT_PAUSE_MS),
      );
    },
    [send, setCount],
  );

  const count = React.useCallback(
    (record: BakeHandRecordView, by: 1 | -1): void => {
      const { recordId } = record;
      const shown = now.current.counts.get(recordId) ?? record.goodPieces;
      now.current.save.reset(recordId);
      setCount(recordId, Math.min(MAX_PIECES, Math.max(0, shown + by)));
      clearTimeout(timers.current.get(recordId));
      timers.current.set(
        recordId,
        setTimeout(() => void sendCount(recordId), COUNT_PAUSE_MS),
      );
    },
    [sendCount, setCount],
  );

  const undo = React.useCallback(
    (record: BakeHandRecordView): void => {
      clearTimeout(timers.current.get(record.recordId));
      timers.current.delete(record.recordId);
      setCount(record.recordId, null);
      now.current.save.reset(record.recordId);
      void send({
        recordId: record.recordId,
        input: { action: "undo", revision: record.revision },
      });
    },
    [send, setCount],
  );

  // A count that waits goes out when the page hides or closes.
  React.useEffect(() => {
    const sendAll = (): void => {
      for (const recordId of [...timers.current.keys()])
        void sendCount(recordId);
    };
    const onVisibility = (): void => {
      if (document.hidden) sendAll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", sendAll);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", sendAll);
      sendAll();
    };
  }, [sendCount]);

  return {
    records,
    unknown,
    running: (recordId) => save.state(recordId).kind === "running",
    problem: (recordId) => {
      const state = save.state(recordId);
      return state.kind === "failed"
        ? {
            text: refusalText(state.error, UNKNOWN_END),
            unknown: endIsUnknown(state.error),
          }
        : null;
    },
    send,
    counts,
    count,
    undo,
  };
}

function withEntry<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
  value: Value,
): ReadonlyMap<string, Value> {
  return new Map(map).set(key, value);
}

function withoutEntry<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}
