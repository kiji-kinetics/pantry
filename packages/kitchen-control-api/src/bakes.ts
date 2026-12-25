import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/**
 * Plan 24 S1: the stock levels of fresh products, the bake proposals that a
 * fall of the counter stock opens, and the bakes that a person records by
 * hand. The Bakes page and the platform share these shapes.
 */

const id = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const name = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const workflowId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
/** A kitchen location as a person names it: letters, digits, space, _ and -. */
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

/**
 * Plan 106 D8: when the level of a sale day must be decided, in minutes from
 * 00:00 of that day; a negative value is on the day before (-480 is 16:00 the
 * day before).
 */
const decideByMinute = Type.Integer({ minimum: -1440, maximum: 1439 });

const weekdayLevel = Type.Object(
  {
    /** 0 is Sunday. */
    weekday: Type.Integer({ minimum: 0, maximum: 6 }),
    firstDate: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
    timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
    /** The level of that day that the person saw. */
    fromPieces: pieces,
    reasonText: textLimit(Type.String({ minLength: 1, maxLength: 500 })),
  },
  { additionalProperties: false },
);

/**
 * What a person or an agent asks of the level of one fresh product (the
 * operation `bake_level.set`, FND-12). A part that is null keeps the value
 * that the level has, so the item and the pieces alone change a level. A new
 * level needs the name, the pieces of one tray and who bakes it.
 */
export const bakeLevelChangeSchema = Type.Object(
  {
    inventoryItemId: id,
    /** The one level, or with `day` the level of that weekday. */
    levelPieces: pieces,
    productName: Type.Union([name, Type.Null()]),
    piecesPerGroup: Type.Union([
      Type.Integer({ minimum: 1, maximum: 1_000 }),
      Type.Null(),
    ]),
    /**
     * A robot kitchen bakes the product with a recipe workflow, or a person
     * bakes it by hand. The location is the name of a kitchen.
     */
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
    /** Plan 106 D8. `{ minute: null }` removes the deadline. */
    decideBy: Type.Union([
      Type.Object(
        { minute: Type.Union([decideByMinute, Type.Null()]) },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    /** Plan 106 D12: the most pieces in one day. `{ pieces: null }` removes it. */
    limit: Type.Union([
      Type.Object(
        { pieces: Type.Union([pieces, Type.Null()]) },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    /**
     * Plan 106 phase 2: with `day`, `levelPieces` is the level of one weekday
     * from `firstDate`, an accepted step of the bake plan. The one level and
     * the other parts stay as they are.
     */
    day: Type.Union([weekdayLevel, Type.Null()]),
    /**
     * The revision that a page read: 0 for a product with no level. Null: the
     * level of now.
     */
    expectedRevision: Type.Union([NonNegativeInteger, Type.Null()]),
  },
  { additionalProperties: false },
);
export type BakeLevelChange = Static<typeof bakeLevelChangeSchema>;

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

/**
 * What a person does with one hand bake. The Portal makes the record id, so
 * that a repeat after a lost answer names the same bake. A correction and an
 * undo name the revision that the person saw.
 */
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

/** A hand bake that the chat agent proposes; the person who asked confirms it. */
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
  /**
   * `recording`, `correcting` and `undoing`: Commerce has not answered, so
   * nobody knows yet if the stock changed. `refused`: Commerce refused the
   * bake, and it counts as nothing.
   */
  state: Type.Union([
    Type.Literal("recording"),
    Type.Literal("recorded"),
    Type.Literal("correcting"),
    Type.Literal("undoing"),
    Type.Literal("undone"),
    Type.Literal("refused"),
  ]),
  plannedPieces: PositiveInteger,
  /** The good pieces that the counter stock has. */
  goodPieces: NonNegativeInteger,
  /** The good pieces that the newest change asks for. */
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

/**
 * The counter stock follows a bake after a moment. Until this age of its
 * newest bake, a product takes no other one: the page shows the bake, and the
 * Platform refuses a second record, for example from another tablet.
 */
export const HAND_BAKE_FRESH_MS = 60_000;

const authorityMode = Type.Union([
  Type.Literal("shadow"),
  Type.Literal("approval"),
]);
export type BakeAuthorityMode = Static<typeof authorityMode>;

/**
 * Plan 24 S5: an admin sets the authority of the bake runs at one kitchen
 * location. In `shadow` mode (the default) an approved proposal starts a run
 * that only watches the cobots; in `approval` mode the run sends its tasks.
 */
const authorityInputSchema = Type.Object(
  {
    kitchenLocation,
    mode: authorityMode,
    /** The revision that the person saw, or null for a location with none. */
    expectedRevision: Type.Union([PositiveInteger, Type.Null()]),
  },
  { additionalProperties: false },
);
export type BakeAuthorityInput = Static<typeof authorityInputSchema>;

const authoritySchema = Type.Object({
  kitchenLocation: Type.String({ minLength: 1 }),
  mode: authorityMode,
  /** Null while the location keeps the default, shadow mode. */
  revision: Type.Union([PositiveInteger, Type.Null()]),
  setBy: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  setAt: Type.Union([time, Type.Null()]),
});
export type BakeAuthorityView = Static<typeof authoritySchema>;

const dayLevelView = Type.Object(
  {
    /** 0 is Sunday. */
    weekday: Type.Integer({ minimum: 0, maximum: 6 }),
    levelPieces: pieces,
    /** The level before `effectiveFrom`; null means the one level. */
    previousPieces: Type.Union([pieces, Type.Null()]),
    effectiveFrom: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  },
  { additionalProperties: true },
);

const stockLevelView = {
  inventoryItemId: id,
  productName: name,
  /** The level of today: the weekday's level (Plan 106) or the one level. */
  levelPieces: pieces,
  /** The one level, which each weekday without its own level keeps. */
  baseLevelPieces: pieces,
  dayLevels: Type.Array(dayLevelView),
  decideByMinute: Type.Union([decideByMinute, Type.Null()]),
  limitPieces: Type.Union([pieces, Type.Null()]),
  piecesPerGroup: PositiveInteger,
  revision: PositiveInteger,
  setBy: Type.String({ minLength: 1 }),
  setAt: time,
  /** The counter stock now, or null when Pantry has no position for it. */
  counterPieces: Type.Union([NonNegativeInteger, Type.Null()]),
  /**
   * The pieces to bake now: the shortfall below the level in whole trays, 0
   * at or above the level, or null when the counter stock is not counted.
   */
  toBakePieces: Type.Union([NonNegativeInteger, Type.Null()]),
  /** The recipe's applied revision, or null when it has none. */
  recipe: Type.Union([
    Type.Object({
      title: Type.String({ minLength: 1 }),
      revision: PositiveInteger,
      /** The minutes of its bake step, or null when it names none. */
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
  /** The time of the read, for the age of a record. */
  readAt: time,
  levels: Type.Array(stockLevelSchema),
  /**
   * The hand bakes of the last 24 hours, and each one whose newest change
   * nobody knows the end of yet, newest first.
   */
  handRecords: Type.Array(handRecordSchema),
  proposals: Type.Array(proposalSchema),
  /** The bake run of each approved proposal (Plan 24 S4), newest first. */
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
  /** The counted products that a level may name. */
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
  /** The locations of the shop's gateways on the Devices page. */
  kitchenLocations: Type.Array(Type.String({ minLength: 1 })),
  /** The authority of each kitchen location and of each level's location. */
  authority: Type.Array(authoritySchema),
  /**
   * What the reader may do: an admin edits a level and the authority, an
   * operator decides.
   */
  access: Type.Object({
    mayEditLevels: Type.Boolean(),
    mayDecide: Type.Boolean(),
  }),
});
export type BakeBoard = Static<typeof boardSchema>;
/** The board without the reader's access, as the Organisation Actor reads it. */
export type BakeBoardRecords = Omit<BakeBoard, "access">;

const decodeAuthorityInput = recordParser(authorityInputSchema);
const decodeDecisionInput = recordParser(decisionInputSchema);
const decodeBoard = recordParser(boardSchema);
const decodeHandBakeInput = recordParser(handBakeInputSchema);
const decodeHandBakeDraft = recordParser(handBakeDraftSchema);
const decodeHandBakeAnswer = recordParser(handBakeAnswerSchema);

/** Null when the body is not an authority mode. */
export function parseBakeAuthorityInput(
  value: unknown,
): BakeAuthorityInput | null {
  const result = decodeAuthorityInput(value);
  return result.ok ? result.value : null;
}

/** Null when the body is not a decision. */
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

/** Null when the body is not an action on a hand bake. */
export function parseHandBakeInput(value: unknown): HandBakeInput | null {
  const result = decodeHandBakeInput(value);
  return result.ok ? result.value : null;
}

/** Null when the value is not a hand bake that an agent proposes. */
export function parseHandBakeDraft(value: unknown): HandBakeDraft | null {
  const result = decodeHandBakeDraft(value);
  return result.ok ? result.value : null;
}

/** The record as the Platform has it after an accepted action. */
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
