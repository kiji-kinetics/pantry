import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

const text = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const longText = textLimit(Type.String({ minLength: 1, maxLength: 500 }));
const date = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
const clock = Type.String({ pattern: "^\\d{2}:\\d{2}$" });
const instant = textLimit(Type.String({ minLength: 1, maxLength: 40 }));
const minor = Type.Integer({ minimum: 0 });
const pieces = Type.Integer({ minimum: 1, maximum: 10_000 });
const weekday = Type.Integer({ minimum: 0, maximum: 6 });
const closed = { additionalProperties: false } as const;

const pastDaySchema = Type.Object(
  {
    date,
    soldPieces: NonNegativeInteger,
    soldOutAt: Type.Union([clock, Type.Null()]),
    onTarget: Type.Boolean(),
    lostPieces: NonNegativeInteger,
    wastePieces: NonNegativeInteger,
    asks: NonNegativeInteger,
    levelPieces: pieces,
  },
  closed,
);

const reasonSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("sold_out"),
      days: NonNegativeInteger,
      of: PositiveInteger,
      times: Type.Array(clock),
      asks: NonNegativeInteger,
    },
    closed,
  ),
  Type.Object(
    {
      kind: Type.Literal("left_over"),
      days: NonNegativeInteger,
      of: PositiveInteger,
      fewest: NonNegativeInteger,
      most: NonNegativeInteger,
    },
    closed,
  ),
  Type.Object({ kind: Type.Literal("nothing_left") }, closed),
  Type.Object({ kind: Type.Literal("no_sell_out") }, closed),
  Type.Object({ kind: Type.Literal("at_limit"), limitPieces: pieces }, closed),
  Type.Object(
    {
      kind: Type.Literal("curve"),
      curve: Type.Union([Type.Literal("product"), Type.Literal("shop")]),
    },
    closed,
  ),
  Type.Object({ kind: Type.Literal("keeps"), days: PositiveInteger }, closed),
  Type.Object(
    {
      kind: Type.Literal("oven"),
      ovenName: text,
      beforePercent: NonNegativeInteger,
      afterPercent: NonNegativeInteger,
      window: Type.Object({ from: clock, to: clock }, closed),
    },
    closed,
  ),
]);
export type BakePlanReason = Static<typeof reasonSchema>;

const priceActionSchema = Type.Object(
  {
    offerId: text,
    expectedOfferRevision: PositiveInteger,
    menuEntryId: text,
    itemName: textLimit(Type.String({ minLength: 1, maxLength: 280 })),
    currency: Type.String({ pattern: "^[A-Z]{3}$" }),
    fromMinor: PositiveInteger,
    toMinor: PositiveInteger,
  },
  closed,
);
export type BakePlanPriceAction = Static<typeof priceActionSchema>;

const suggestionSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("level"),
      fromPieces: pieces,
      toPieces: pieces,
      firstDate: date,
      lower: Type.Union([
        Type.Object(
          {
            inventoryItemId: text,
            productName: text,
            fromPieces: pieces,
            toPieces: pieces,
          },
          closed,
        ),
        Type.Null(),
      ]),
      reasons: Type.Array(reasonSchema),
      reasonText: longText,
    },
    closed,
  ),
  Type.Object(
    {
      kind: Type.Literal("price"),
      action: priceActionSchema,
      firstDate: date,
      reasons: Type.Array(reasonSchema),
      reasonText: longText,
    },
    closed,
  ),
]);
export type BakePlanSuggestion = Static<typeof suggestionSchema>;

const paidOffDaySchema = Type.Object(
  {
    date,
    soldPieces: NonNegativeInteger,
    extraPieces: NonNegativeInteger,
    gainMinor: minor,
    soldOutAt: Type.Union([clock, Type.Null()]),
  },
  closed,
);

const paidOffSchema = Type.Object(
  {
    stepId: text,
    inventoryItemId: text,
    productName: text,
    weekday,
    kind: Type.Union([Type.Literal("level"), Type.Literal("price")]),
    fromValue: NonNegativeInteger,
    toValue: NonNegativeInteger,
    firstDate: date,
    soldOutBefore: Type.Union([clock, Type.Null()]),
    days: Type.Array(paidOffDaySchema),
    gainMinor: minor,
  },
  closed,
);
export type BakePlanPaidOff = Static<typeof paidOffSchema>;

const rowSchema = Type.Object(
  {
    inventoryItemId: text,
    productName: text,
    variantId: Type.Union([text, Type.Null()]),
    levelPieces: pieces,
    orderedPieces: Type.Union([NonNegativeInteger, Type.Null()]),
    trayPieces: PositiveInteger,
    limitPieces: Type.Union([pieces, Type.Null()]),
    keepsDays: PositiveInteger,
    state: Type.Union([
      Type.Object(
        {
          kind: Type.Literal("sold_out"),
          lastAt: clock,
          days: PositiveInteger,
          of: PositiveInteger,
        },
        closed,
      ),
      Type.Object({ kind: Type.Literal("on_target"), lastAt: clock }, closed),
      Type.Object(
        {
          kind: Type.Literal("left_over"),
          pieces: PositiveInteger,
          days: PositiveInteger,
          of: PositiveInteger,
        },
        closed,
      ),
      Type.Object({ kind: Type.Literal("steady") }, closed),
      Type.Object(
        {
          kind: Type.Literal("needs_days"),
          days: NonNegativeInteger,
        },
        closed,
      ),
      Type.Object({ kind: Type.Literal("needs_cost") }, closed),
    ]),
    pastDays: Type.Array(pastDaySchema),
    suggestion: Type.Union([suggestionSchema, Type.Null()]),
    dismissedUntil: Type.Union([date, Type.Null()]),
    decideBy: Type.Union([
      Type.Object(
        {
          at: instant,
          date,
          time: clock,
          passed: Type.Boolean(),
        },
        closed,
      ),
      Type.Null(),
    ]),
    paidOff: Type.Array(paidOffSchema),
  },
  closed,
);
export type BakePlanRow = Static<typeof rowSchema>;

const ovenLoadSchema = Type.Object(
  {
    ovenKey: text,
    ovenName: text,
    window: Type.Object({ from: clock, to: clock }, closed),
    percent: NonNegativeInteger,
    items: Type.Array(
      Type.Object(
        {
          inventoryItemId: text,
          pieces: NonNegativeInteger,
          batches: NonNegativeInteger,
          minutes: Type.Number({ minimum: 0 }),
        },
        closed,
      ),
    ),
  },
  closed,
);
export type BakePlanOvenLoad = Static<typeof ovenLoadSchema>;

const planSchema = Type.Object(
  {
    ok: Type.Literal(true),
    timeZone: text,
    date,
    weekday,
    currency: Type.Union([text, Type.Null()]),
    lastFourWeeks: Type.Object(
      {
        lostProfitMinor: Type.Union([minor, Type.Null()]),
        wasteMinor: Type.Union([minor, Type.Null()]),
      },
      closed,
    ),
    rows: Type.Array(rowSchema),
    paidOff: Type.Object(
      {
        since: Type.Union([date, Type.Null()]),
        gainMinor: minor,
        latest: Type.Union([paidOffSchema, Type.Null()]),
      },
      closed,
    ),
    ovens: Type.Array(ovenLoadSchema),
    ovenUnknown: Type.Array(
      Type.Object({ inventoryItemId: text, reason: text }, closed),
    ),
  },
  closed,
);
export type BakePlan = Static<typeof planSchema>;

const decodePlan = recordParser(planSchema);

export function parseBakePlan(value: unknown): BakePlan {
  const result = decodePlan(value);
  if (!result.ok) throw new Error("The bake plan answer is not valid.");
  return result.value;
}

export const bakePlanAcceptSchema = Type.Object(
  {
    inventoryItemId: text,
    weekday,
    fromPieces: pieces,
    toPieces: pieces,
    firstDate: date,
    timeZone: text,
    reasonText: longText,
    lower: Type.Union([
      Type.Object(
        { inventoryItemId: text, fromPieces: pieces, toPieces: pieces },
        closed,
      ),
      Type.Null(),
    ]),
  },
  closed,
);
export type BakePlanAcceptInput = Static<typeof bakePlanAcceptSchema>;

export const replacedDayLevelsSchema = Type.Array(
  Type.Object(
    {
      stepId: Type.String({ pattern: "^step_[a-f0-9]{32}(?:_lower)?$" }),
      revision: PositiveInteger,
      before: Type.Union([
        Type.Object(
          {
            levelPieces: pieces,
            previousPieces: Type.Union([pieces, Type.Null()]),
            effectiveFrom: date,
            timeZone: Type.String({ pattern: "^[A-Za-z0-9_+/-]{1,64}$" }),
          },
          closed,
        ),
        Type.Null(),
      ]),
    },
    closed,
  ),
  { minItems: 1, maxItems: 2 },
);
export type ReplacedDayLevels = Static<typeof replacedDayLevelsSchema>;

export const bakePlanWithdrawSchema = Type.Object(
  { inventoryItemId: text, steps: replacedDayLevelsSchema },
  closed,
);
export type BakePlanWithdrawInput = Static<typeof bakePlanWithdrawSchema>;

export const bakePlanDismissSchema = Type.Object(
  { inventoryItemId: text, weekday, timeZone: text },
  closed,
);
export type BakePlanDismissInput = Static<typeof bakePlanDismissSchema>;

const priceStepInputSchema = Type.Object(
  {
    inventoryItemId: text,
    weekday,
    fromMinor: PositiveInteger,
    toMinor: PositiveInteger,
    firstDate: date,
    reasonText: longText,
  },
  closed,
);
export type BakePlanPriceStepInput = Static<typeof priceStepInputSchema>;
export const parseBakePlanPriceStepInput = recordParser(priceStepInputSchema);
