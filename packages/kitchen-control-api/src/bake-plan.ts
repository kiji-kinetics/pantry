import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/**
 * Plan 106 phase 2: the bake plan of the next sale day on the Bakes page. For
 * each product with a level: the last 4 same weekdays as one short state, the
 * level of that day, and a suggested level or price with its reasons. The
 * paid-off lines show what each accepted step earned (D7); the deadline shows
 * when the dough of a product must be decided (D8); the oven loads (D10) show
 * whether the levels fit the oven of the products with a recipe workflow.
 * The Bakes page, the agent and the deadline card share these shapes.
 */

const text = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const longText = textLimit(Type.String({ minLength: 1, maxLength: 500 }));
const date = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
/** A local time of day, `HH:MM`, in the time zone of the plan. */
const clock = Type.String({ pattern: "^\\d{2}:\\d{2}$" });
const instant = textLimit(Type.String({ minLength: 1, maxLength: 40 }));
const minor = Type.Integer({ minimum: 0 });
const pieces = Type.Integer({ minimum: 1, maximum: 10_000 });
const weekday = Type.Integer({ minimum: 0, maximum: 6 });
const closed = { additionalProperties: false } as const;

/** One of the last same weekdays, for the state line and the chart. */
const pastDaySchema = Type.Object(
  {
    date,
    soldPieces: NonNegativeInteger,
    /** The first local time off sale; null when the product did not sell out. */
    soldOutAt: Type.Union([clock, Type.Null()]),
    /** A sell-out in the last 60 minutes before the close of a 1-day product. */
    onTarget: Type.Boolean(),
    lostPieces: NonNegativeInteger,
    wastePieces: NonNegativeInteger,
    asks: NonNegativeInteger,
    /** The level that held on that day. */
    levelPieces: pieces,
  },
  closed,
);

/** Why the plan suggests a step, as facts that each language words. */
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

/** The Commerce action that a price step opens (D12), as the engine has it now. */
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
      /** The first sale date that Accept changes. */
      firstDate: date,
      /** A product on the same oven that gives oven time (D10). */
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
      /** The reasons in English, for the receipt, the agent and Slack. */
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
    /** Pieces sold above the old level, or every piece of a price step. */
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
    /** The sell-out time on the last same weekday before the step. */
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
    /** The level on the plan's sale date. */
    levelPieces: pieces,
    trayPieces: PositiveInteger,
    limitPieces: Type.Union([pieces, Type.Null()]),
    /** The days that a lot of the product keeps, from its lots; 1 without lots. */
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
          /** Same weekdays with sales since the last change of the level. */
          days: NonNegativeInteger,
        },
        closed,
      ),
      Type.Object({ kind: Type.Literal("needs_cost") }, closed),
    ]),
    pastDays: Type.Array(pastDaySchema),
    suggestion: Type.Union([suggestionSchema, Type.Null()]),
    /** A dismissed suggestion stays away until this date. */
    dismissedUntil: Type.Union([date, Type.Null()]),
    /** The deadline of the plan's sale date (D8), or null without one. */
    decideBy: Type.Union([
      Type.Object(
        {
          at: instant,
          /** The local date and time of the deadline. */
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
    /** The sale date of the plan: tomorrow in the shop's time zone. */
    date,
    weekday,
    currency: Type.Union([text, Type.Null()]),
    /** The lost margin and the waste of the last 4 weeks, every product. */
    lastFourWeeks: Type.Object(
      {
        lostProfitMinor: Type.Union([minor, Type.Null()]),
        wasteMinor: Type.Union([minor, Type.Null()]),
      },
      closed,
    ),
    rows: Type.Array(rowSchema),
    /** Every accepted step's result, newest first (D7). */
    paidOff: Type.Object(
      {
        since: Type.Union([date, Type.Null()]),
        gainMinor: minor,
        latest: Type.Union([paidOffSchema, Type.Null()]),
      },
      closed,
    ),
    /** The products that have no oven time, with the reason (D10). */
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

const acceptInputSchema = Type.Object(
  {
    inventoryItemId: text,
    weekday,
    fromPieces: pieces,
    toPieces: pieces,
    firstDate: date,
    timeZone: text,
    reasonText: longText,
    /** A product on the same oven that gives its oven time (D10). */
    lower: Type.Optional(
      Type.Union([
        Type.Object(
          { inventoryItemId: text, fromPieces: pieces, toPieces: pieces },
          closed,
        ),
        Type.Null(),
      ]),
    ),
  },
  closed,
);
export type BakePlanAcceptInput = Static<typeof acceptInputSchema>;
export const parseBakePlanAcceptInput = recordParser(acceptInputSchema);

const dismissInputSchema = Type.Object(
  { inventoryItemId: text, weekday, timeZone: text },
  closed,
);
export type BakePlanDismissInput = Static<typeof dismissInputSchema>;
export const parseBakePlanDismissInput = recordParser(dismissInputSchema);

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
