import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";

const id = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const name = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const workflowId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
const KITCHEN_LOCATION = "^[\\p{L}\\p{N}][\\p{L}\\p{N} _-]{0,63}$";
export const KITCHEN_LOCATION_PATTERN = new RegExp(KITCHEN_LOCATION, "u");
const kitchenLocation = Type.String({ pattern: KITCHEN_LOCATION });
const pieces = Type.Integer({ minimum: 1, maximum: 10_000 });
const time = NonNegativeInteger;
const role = Type.Union([
  Type.Literal("owner"),
  Type.Literal("admin"),
  Type.Literal("operator"),
]);

const decideByMinute = Type.Integer({ minimum: -1440, maximum: 1439 });

const weekdayLevel = Type.Object(
  {
    weekday: Type.Integer({ minimum: 0, maximum: 6 }),
    firstDate: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
    timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
    fromPieces: pieces,
    reasonText: textLimit(Type.String({ minLength: 1, maxLength: 500 })),
  },
  { additionalProperties: false },
);

export const bakeLevelChangeSchema = Type.Object(
  {
    inventoryItemId: id,
    levelPieces: pieces,
    productName: Type.Union([name, Type.Null()]),
    piecesPerGroup: Type.Union([
      Type.Integer({ minimum: 1, maximum: 1_000 }),
      Type.Null(),
    ]),
    baker: Type.Union([
      Type.Object(
        { kind: Type.Literal("hand") },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("robots"),
          workflowId,
          kitchenLocation: textLimit(
            Type.String({ minLength: 1, maxLength: 64 }),
          ),
        },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    decideBy: Type.Union([
      Type.Object(
        { minute: Type.Union([decideByMinute, Type.Null()]) },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    limit: Type.Union([
      Type.Object(
        { pieces: Type.Union([pieces, Type.Null()]) },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    day: Type.Union([weekdayLevel, Type.Null()]),
    expectedRevision: Type.Union([NonNegativeInteger, Type.Null()]),
  },
  { additionalProperties: false },
);
export type BakeLevelChange = Static<typeof bakeLevelChangeSchema>;

export const replacedBakeLevelSchema = Type.Object(
  {
    levelPieces: pieces,
    piecesPerGroup: PositiveInteger,
    baker: Type.Union([
      Type.Object(
        { kind: Type.Literal("hand") },
        { additionalProperties: false },
      ),
      Type.Object(
        { kind: Type.Literal("robots"), workflowId, kitchenLocation },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    decideByMinute: Type.Union([decideByMinute, Type.Null()]),
    limitPieces: Type.Union([pieces, Type.Null()]),
  },
  { additionalProperties: false },
);
export type ReplacedBakeLevel = Static<typeof replacedBakeLevelSchema>;

const decisionInputSchema = Type.Union([
  Type.Object(
    { decision: Type.Literal("approve") },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      decision: Type.Literal("reject"),
      reason: textLimit(Type.String({ minLength: 1, maxLength: 500 })),
    },
    { additionalProperties: false },
  ),
]);
export type BakeDecisionInput = Static<typeof decisionInputSchema>;

const handRecordId = Type.String({ pattern: "^hand_[a-f0-9]{24}$" });
const goodPieces = Type.Integer({ minimum: 0, maximum: 10_000 });

const handBakeInputSchema = Type.Union([
  Type.Object(
    {
      action: Type.Literal("record"),
      inventoryItemId: id,
      plannedPieces: pieces,
      goodPieces,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { action: Type.Literal("correct"), revision: PositiveInteger, goodPieces },
    { additionalProperties: false },
  ),
  Type.Object(
    { action: Type.Literal("undo"), revision: PositiveInteger },
    { additionalProperties: false },
  ),
]);
export type HandBakeInput = Static<typeof handBakeInputSchema>;

const handBakeDraftSchema = Type.Object(
  {
    inventoryItemId: id,
    productName: name,
    plannedPieces: pieces,
    goodPieces,
  },
  { additionalProperties: false },
);
export type HandBakeDraft = Static<typeof handBakeDraftSchema>;

const handRecordSchema = Type.Object({
  recordId: handRecordId,
  inventoryItemId: id,
  productName: name,
  state: Type.Union([
    Type.Literal("recording"),
    Type.Literal("recorded"),
    Type.Literal("correcting"),
    Type.Literal("undoing"),
    Type.Literal("undone"),
    Type.Literal("refused"),
  ]),
  plannedPieces: PositiveInteger,
  goodPieces: NonNegativeInteger,
  targetPieces: NonNegativeInteger,
  revision: PositiveInteger,
  recordedBy: Type.String({ minLength: 1 }),
  recordedRole: role,
  recordedAt: time,
  changedBy: Type.String({ minLength: 1 }),
  changedAt: time,
  stockReceiptId: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  undone: Type.Union([
    Type.Object({ by: Type.String({ minLength: 1 }), at: time }),
    Type.Null(),
  ]),
});
export type BakeHandRecordView = Static<typeof handRecordSchema>;

const handBakeAnswerSchema = Type.Object({ record: handRecordSchema });

export const HAND_BAKE_FRESH_MS = 60_000;

const authorityMode = Type.Union([
  Type.Literal("shadow"),
  Type.Literal("approval"),
]);
export type BakeAuthorityMode = Static<typeof authorityMode>;

const authorityInputSchema = Type.Object(
  {
    kitchenLocation,
    mode: authorityMode,
    expectedRevision: Type.Union([PositiveInteger, Type.Null()]),
  },
  { additionalProperties: false },
);
export type BakeAuthorityInput = Static<typeof authorityInputSchema>;

const authoritySchema = Type.Object({
  kitchenLocation: Type.String({ minLength: 1 }),
  mode: authorityMode,
  revision: Type.Union([PositiveInteger, Type.Null()]),
  setBy: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  setAt: Type.Union([time, Type.Null()]),
});
export type BakeAuthorityView = Static<typeof authoritySchema>;

const dayLevelView = Type.Object(
  {
    weekday: Type.Integer({ minimum: 0, maximum: 6 }),
    levelPieces: pieces,
    previousPieces: Type.Union([pieces, Type.Null()]),
    effectiveFrom: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  },
  { additionalProperties: true },
);

const stockLevelView = {
  inventoryItemId: id,
  productName: name,
  levelPieces: pieces,
  baseLevelPieces: pieces,
  dayLevels: Type.Array(dayLevelView),
  decideByMinute: Type.Union([decideByMinute, Type.Null()]),
  limitPieces: Type.Union([pieces, Type.Null()]),
  piecesPerGroup: PositiveInteger,
  revision: PositiveInteger,
  setBy: Type.String({ minLength: 1 }),
  setAt: time,
  counterPieces: Type.Union([NonNegativeInteger, Type.Null()]),
  toBakePieces: Type.Union([NonNegativeInteger, Type.Null()]),
  recipe: Type.Union([
    Type.Object({
      title: Type.String({ minLength: 1 }),
      revision: PositiveInteger,
      bakeMinutes: Type.Union([PositiveInteger, Type.Null()]),
    }),
    Type.Null(),
  ]),
};
const stockLevelSchema = Type.Union([
  Type.Object({
    ...stockLevelView,
    workflowId,
    kitchenLocation: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    ...stockLevelView,
    workflowId: Type.Null(),
    kitchenLocation: Type.Null(),
  }),
]);
export type BakeStockLevelView = Static<typeof stockLevelSchema>;

const proposalSchema = Type.Object({
  proposalId: Type.String({ pattern: "^bake_[a-f0-9]{24}$" }),
  inventoryItemId: id,
  productName: name,
  state: Type.Union([
    Type.Literal("waiting"),
    Type.Literal("open"),
    Type.Literal("approved"),
    Type.Literal("rejected"),
    Type.Literal("ended"),
  ]),
  origin: Type.Union([Type.Literal("stock"), Type.Literal("agent")]),
  caseId: Type.String({ minLength: 1 }),
  workflowId,
  workflowRevision: PositiveInteger,
  workflowDigest: textLimit(Type.String({ minLength: 64, maxLength: 64 })),
  quantityPieces: PositiveInteger,
  mouldGroups: PositiveInteger,
  piecesPerGroup: PositiveInteger,
  kitchenLocation: Type.String({ minLength: 1 }),
  oven: Type.Union([
    Type.Object({
      deviceId: Type.String({ minLength: 1 }),
      name: Type.String({ minLength: 1 }),
    }),
    Type.Null(),
  ]),
  stockLocationId: Type.Union([Type.String(), Type.Null()]),
  stockAvailable: NonNegativeInteger,
  stockLevel: PositiveInteger,
  proposedBy: Type.String({ minLength: 1 }),
  proposedAt: time,
  openedAt: Type.Union([time, Type.Null()]),
  announcedAt: Type.Union([time, Type.Null()]),
  decision: Type.Union([
    Type.Object({
      by: Type.String({ minLength: 1 }),
      role,
      via: Type.Union([Type.Literal("portal"), Type.Literal("slack")]),
      at: time,
      reason: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
    }),
    Type.Null(),
  ]),
  endedAt: Type.Union([time, Type.Null()]),
  endReason: Type.Union([Type.String(), Type.Null()]),
});
export type BakeProposalView = Static<typeof proposalSchema>;

const boardSchema = Type.Object({
  ok: Type.Literal(true),
  readAt: time,
  levels: Type.Array(stockLevelSchema),
  handRecords: Type.Array(handRecordSchema),
  proposals: Type.Array(proposalSchema),
  runs: Type.Array(
    Type.Object({
      runId: Type.String({ minLength: 1 }),
      proposalId: Type.String({ pattern: "^bake_[a-f0-9]{24}$" }),
      mode: authorityMode,
      state: Type.Union([
        Type.Literal("not_started"),
        Type.Literal("running"),
        Type.Literal("paused"),
        Type.Literal("held"),
        Type.Literal("completed"),
        Type.Literal("stopped"),
        Type.Literal("checked"),
      ]),
      problem: Type.Union([
        Type.Object({
          code: Type.String({ minLength: 1 }),
          message: Type.String({ minLength: 1 }),
        }),
        Type.Null(),
      ]),
      holdCode: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
      startedAt: Type.Union([time, Type.Null()]),
      endedAt: Type.Union([time, Type.Null()]),
      goodPieces: Type.Union([NonNegativeInteger, Type.Null()]),
    }),
  ),
  products: Type.Array(
    Type.Object({
      inventoryItemId: id,
      name: Type.String({ minLength: 1 }),
      counterPieces: Type.Union([NonNegativeInteger, Type.Null()]),
    }),
  ),
  workflows: Type.Array(
    Type.Object({
      workflowId,
      title: Type.String({ minLength: 1 }),
      revision: PositiveInteger,
    }),
  ),
  kitchenLocations: Type.Array(Type.String({ minLength: 1 })),
  authority: Type.Array(authoritySchema),
  access: Type.Object({
    mayEditLevels: Type.Boolean(),
    mayDecide: Type.Boolean(),
  }),
});
export type BakeBoard = Static<typeof boardSchema>;
export type BakeBoardRecords = Omit<BakeBoard, "access">;

const decodeAuthorityInput = recordParser(authorityInputSchema);
const decodeDecisionInput = recordParser(decisionInputSchema);
const decodeBoard = recordParser(boardSchema);
const decodeHandBakeInput = recordParser(handBakeInputSchema);
const decodeHandBakeDraft = recordParser(handBakeDraftSchema);
const decodeHandBakeAnswer = recordParser(handBakeAnswerSchema);

export function parseBakeAuthorityInput(
  value: unknown,
): BakeAuthorityInput | null {
  const result = decodeAuthorityInput(value);
  return result.ok ? result.value : null;
}

export function parseBakeDecisionInput(
  value: unknown,
): BakeDecisionInput | null {
  const result = decodeDecisionInput(value);
  if (!result.ok) return null;
  return result.value.decision === "reject" &&
    result.value.reason.trim().length === 0
    ? null
    : result.value;
}

export function parseHandBakeInput(value: unknown): HandBakeInput | null {
  const result = decodeHandBakeInput(value);
  return result.ok ? result.value : null;
}

export function parseHandBakeDraft(value: unknown): HandBakeDraft | null {
  const result = decodeHandBakeDraft(value);
  return result.ok ? result.value : null;
}

export function parseHandBakeAnswer(value: unknown): BakeHandRecordView {
  const result = decodeHandBakeAnswer(value);
  if (!result.ok) throw new Error("The hand bake answer is not valid.");
  return result.value.record;
}

export function parseBakeBoard(value: unknown): BakeBoard {
  const result = decodeBoard(value);
  if (!result.ok) throw new Error("The bakes answer is not valid.");
  return result.value;
}
