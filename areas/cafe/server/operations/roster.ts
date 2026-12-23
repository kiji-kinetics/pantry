import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  addShopDays,
  isShopDate,
  shopMinuteText,
  shopWeekday,
  STAFF_PERSON_ID_PATTERN,
  STAFF_SHIFTS_PER_DAY,
  type DayShifts,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationContext,
  type OperationCardContext,
  type OperationFact,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import { readStaffDays, setStaffShifts } from "../data/staff-roster";

/** The shifts of the roster (Plan 102 phase 2), as an operation (FND-12). */

const DATE = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
/** As many as one save of the page holds. */
const MAX_DAYS = 2_000;

const shiftsSchema = Type.Array(
  Type.Object(
    {
      startsAtMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
      endsAtMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
    },
    { additionalProperties: false },
  ),
  { maxItems: STAFF_SHIFTS_PER_DAY },
);

const inputSchema = Type.Object(
  {
    days: Type.Array(
      Type.Object(
        {
          personId: Type.String({ pattern: STAFF_PERSON_ID_PATTERN }),
          date: Type.String({ pattern: DATE }),
          shifts: shiftsSchema,
          before: Type.Union([shiftsSchema, Type.Null()]),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: MAX_DAYS },
    ),
  },
  { additionalProperties: false },
);

type RosterDay = Static<typeof inputSchema>["days"][number];

export const rosterShiftsSet = defineOperation({
  id: "roster.shifts_set",
  title: { en: "Change the roster", ja: "シフトを変更" },
  description:
    "Set the shifts of people on dates. Each entry of days replaces the shifts of one person on one date: one shift, two shifts for a split day, or an empty list for a day off. " +
    "Read roster_read first, and give personId from it. startsAtMinute and endsAtMinute are minutes from midnight in the shop's time zone: 09:00 is 540 and 17:30 is 1050. A shift ends on the date on which it starts. " +
    "before: null for a change that the person asked for. Give all days of one request in one call: either each day changes, or none. Only when the person asks. It does not add, rename or remove a person: a person does that on the Hours & roster page.",
  input: inputSchema,
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      days: Type.Integer({ minimum: 1 }),
      shifts: Type.Integer({ minimum: 0 }),
      firstDate: Type.String({ pattern: DATE }),
      /** The shifts before the change, in the order of the days. */
      replaced: Type.Array(shiftsSchema),
    },
    { additionalProperties: false },
  ),
  check: ({ days }) =>
    days.every(
      ({ date, shifts, before }) =>
        isShopDate(date) &&
        inOrder(shifts) &&
        (before === null || inOrder(before)),
    )
      ? null
      : "staff_roster_invalid",
  refusals: {
    staff_roster_invalid: {
      status: 422,
      words: {
        en: "A shift must start before it ends, on one date, and two shifts must not overlap.",
        ja: "シフトは同じ日の中で開始が終了より前になるようにし、重ならないようにしてください。",
      },
      agent: "Correct the times and call the tool again.",
    },
    staff_roster_changed: {
      status: 409,
      words: {
        en: "Another person changed the roster at the same time.",
        ja: "ほかの人が同時にシフトを変更しました。",
      },
      agent: "Call roster_read before you try again.",
    },
    staff_person_unknown: {
      status: 422,
      words: {
        en: "The roster has no such person.",
        ja: "その人はシフト表にいません。",
      },
      agent: "Call roster_read for the people.",
    },
    staff_person_archived: {
      status: 422,
      words: {
        en: "That person is archived, so the person gets no new shift.",
        ja: "その人はアーカイブ済みのため、新しいシフトを追加できません。",
      },
    },
    staff_person_limit: {
      status: 422,
      words: {
        en: "The roster has too many people.",
        ja: "シフト表の人数が上限を超えています。",
      },
    },
  },
  subject: ({ days }) => ({
    type: "roster_week",
    id: weekStart(firstDate(days)),
  }),
  authority: {
    capability: CAPABILITY_KEYS.rosterSave,
    role: "operator",
    readRole: "operator",
  },
  // Ids, dates and minutes: the input holds no text.
  content: { scope: "roster:cafe", reaches: "organisation", readers: "asker" },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "roster.shifts_set",
    // The days as they were, if nobody changed them since.
    input: ({ days }, { replaced }) => ({
      days: days.map(({ personId, date, shifts }, index) => ({
        personId,
        date,
        shifts: replaced[index] ?? [],
        before: shifts,
      })),
    }),
  },
  readBack: "roster_read",
  card: async ({ scope }: OperationCardContext<Env>, { days }) => {
    const shown = days.slice(0, MAX_FACT_DAYS);
    const today = await readStaffDays(
      scope.database,
      scope.organisationId,
      shown,
    );
    const facts = [
      ...shown.map((day, index): OperationFact => {
        // The name of a person is text, so it is in the values of the card.
        const name = today[index]?.name ?? "?";
        return {
          label: { en: day.date, ja: day.date },
          before: shiftsText(name, today[index]?.shifts ?? []),
          after: shiftsText(name, day.shifts),
          written: true,
        };
      }),
      ...(days.length > shown.length
        ? [
            {
              label: { en: "More days", ja: "ほかの日" },
              before: null,
              after: String(days.length - shown.length),
            },
          ]
        : []),
    ];
    return { kind: "card", facts };
  },
  say: {
    en: ({ changed, days, firstDate: date }) =>
      changed
        ? days === 1
          ? `The shift on ${date} is saved.`
          : `The shifts of ${String(days)} days are saved.`
        : "The roster already had these shifts.",
    ja: ({ changed, days, firstDate: date }) =>
      changed
        ? days === 1
          ? `${date}のシフトを保存しました。`
          : `${String(days)}日分のシフトを保存しました。`
        : "シフトはすでにこの内容です。",
  },
  run: async ({ scope, actor, now }: OperationContext<Env>, { days }) => {
    const saved = await setStaffShifts(scope.database, {
      organisationId: scope.organisationId,
      days,
      userId: actor.member.userId,
      now,
    });
    return saved.ok
      ? {
          kind: "done",
          outcome: {
            changed: saved.value.changed,
            days: days.length,
            shifts: days.reduce((sum, day) => sum + day.shifts.length, 0),
            firstDate: firstDate(days),
            replaced: saved.value.replaced.map((shifts) => [...shifts]),
          },
        }
      : { kind: "refused", code: saved.error };
  },
});

/** A card of more days than this gives the number of the others. */
const MAX_FACT_DAYS = 40;

function shiftsText(name: string, shifts: DayShifts): OperationFact["before"] {
  if (shifts.length === 0)
    return { en: `${name}: no shift`, ja: `${name}: シフトなし` };
  const times = shifts.map(
    (shift) =>
      `${shopMinuteText(shift.startsAtMinute)}–${shopMinuteText(shift.endsAtMinute)}`,
  );
  return `${name}: ${times.join(", ")}`;
}

function inOrder(shifts: RosterDay["shifts"]): boolean {
  return shifts.every(
    (shift, index) =>
      shift.startsAtMinute < shift.endsAtMinute &&
      (index === 0 ||
        (shifts[index - 1]?.endsAtMinute ?? 0) <= shift.startsAtMinute),
  );
}

function firstDate(days: readonly RosterDay[]): string {
  return days.map((day) => day.date).sort()[0] ?? "";
}

/** The Monday of a date: the week that the roster page shows. */
function weekStart(date: string): string {
  return addShopDays(date, -shopWeekday(date));
}
