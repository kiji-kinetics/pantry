import {
  HAND_BAKE_FRESH_MS,
  type BakeBoard,
  type BakeHandRecordView,
  type BakeProposalView,
  type BakeStockLevelView,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";

export type HandBakeWrite = Readonly<{
  recordId: string;
  input: HandBakeInput;
}>;

export type BakeRowView =
  | Readonly<{ kind: "proposal"; proposal: BakeProposalView }>
  | Readonly<{ kind: "unknown"; write: HandBakeWrite }>
  | Readonly<{ kind: "saving"; pieces: number }>
  | Readonly<{ kind: "baked"; record: BakeHandRecordView }>
  | Readonly<{ kind: "todo"; pieces: number }>
  | Readonly<{ kind: "enough" }>
  | Readonly<{ kind: "uncounted" }>;

const LOST_MS = 8_000;

export function newestRecords(
  board: readonly BakeHandRecordView[],
  answers: ReadonlyMap<string, BakeHandRecordView>,
): readonly BakeHandRecordView[] {
  const records = new Map(board.map((record) => [record.recordId, record]));
  for (const answer of answers.values()) {
    const known = records.get(answer.recordId);
    if (known === undefined || isLater(answer, known))
      records.set(answer.recordId, answer);
  }
  return [...records.values()].sort(
    (left, right) => right.recordedAt - left.recordedAt,
  );
}

function isLater(left: BakeHandRecordView, right: BakeHandRecordView): boolean {
  return (
    left.revision > right.revision ||
    (left.revision === right.revision && left.changedAt > right.changedAt)
  );
}

export function isUnsettledRecord(record: BakeHandRecordView): boolean {
  return (
    record.state === "recording" ||
    record.state === "correcting" ||
    record.state === "undoing"
  );
}

export function writeOfRecord(record: BakeHandRecordView): HandBakeWrite {
  const { recordId } = record;
  switch (record.state) {
    case "correcting":
      return {
        recordId,
        input: {
          action: "correct",
          revision: record.revision - 1,
          goodPieces: record.targetPieces,
        },
      };
    case "undoing":
      return {
        recordId,
        input: { action: "undo", revision: record.revision - 1 },
      };
    default:
      return {
        recordId,
        input: {
          action: "record",
          inventoryItemId: record.inventoryItemId,
          plannedPieces: record.plannedPieces,
          goodPieces: record.targetPieces,
        },
      };
  }
}

export function isResolved(
  write: HandBakeWrite,
  record: BakeHandRecordView | undefined,
): boolean {
  if (record === undefined || isUnsettledRecord(record)) return false;
  return (
    write.input.action === "record" || record.revision > write.input.revision
  );
}

function isRecorded(record: BakeHandRecordView): boolean {
  return (
    record.state === "recorded" ||
    record.state === "correcting" ||
    record.state === "undoing"
  );
}

export type RowDraft = Readonly<{
  pressed: Readonly<{ recordId: string; pieces: number }> | null;
  unknown: ReadonlyMap<string, HandBakeWrite>;
  running: (recordId: string) => boolean;
  counting: string | null;
  listed: ReadonlySet<string>;
  oneTray: boolean;
}>;

export function bakeRowView(
  level: BakeStockLevelView,
  board: BakeBoard,
  records: readonly BakeHandRecordView[],
  draft: RowDraft,
  now: number,
): BakeRowView {
  const own = records.filter(
    (record) => record.inventoryItemId === level.inventoryItemId,
  );
  const unknownWrite = (recordId: string): HandBakeWrite | null => {
    const write = draft.unknown.get(recordId);
    const record = own.find((item) => item.recordId === recordId);
    return write === undefined || isResolved(write, record) ? null : write;
  };
  const { pressed } = draft;
  if (pressed !== null) {
    const write = unknownWrite(pressed.recordId);
    if (write !== null) return { kind: "unknown", write };
    if (
      draft.running(pressed.recordId) &&
      !own.some(
        (record) => record.recordId === pressed.recordId && isRecorded(record),
      )
    )
      return { kind: "saving", pieces: pressed.pieces };
  }
  for (const record of own) {
    const write = unknownWrite(record.recordId);
    if (write !== null) return { kind: "unknown", write };
  }
  const unsettled = own.find(
    (record) => isUnsettledRecord(record) && !draft.running(record.recordId),
  );
  if (unsettled !== undefined)
    return now - unsettled.changedAt < LOST_MS
      ? { kind: "saving", pieces: unsettled.targetPieces }
      : { kind: "unknown", write: writeOfRecord(unsettled) };
  const newest = own.find(isRecorded);
  if (
    newest !== undefined &&
    !draft.listed.has(newest.recordId) &&
    (now - newest.changedAt < HAND_BAKE_FRESH_MS ||
      draft.running(newest.recordId) ||
      draft.counting === newest.recordId)
  )
    return { kind: "baked", record: newest };
  const proposal = board.proposals.find(
    (item) =>
      item.inventoryItemId === level.inventoryItemId &&
      (item.state === "open" || item.state === "approved"),
  );
  if (proposal !== undefined) return { kind: "proposal", proposal };
  if (level.toBakePieces === null) return { kind: "uncounted" };
  if (level.toBakePieces > 0)
    return { kind: "todo", pieces: level.toBakePieces };
  return draft.oneTray
    ? { kind: "todo", pieces: level.piecesPerGroup }
    : { kind: "enough" };
}

export function nextRowChange(
  records: readonly BakeHandRecordView[],
  now: number,
): number | null {
  const times = records
    .flatMap((record) => [
      record.changedAt +
        (isUnsettledRecord(record) ? LOST_MS : HAND_BAKE_FRESH_MS),
    ])
    .filter((time) => time > now);
  return times.length === 0 ? null : Math.min(...times);
}

export function bakedToday(
  records: readonly BakeHandRecordView[],
  shown: ReadonlySet<string>,
  now: number,
): readonly BakeHandRecordView[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return records.filter(
    (record) =>
      isRecorded(record) &&
      record.recordedAt >= midnight.getTime() &&
      !shown.has(record.recordId),
  );
}

export function wastedPieces(
  record: Readonly<{ plannedPieces: number }>,
  goodPieces: number,
): number {
  return Math.max(0, record.plannedPieces - goodPieces);
}
