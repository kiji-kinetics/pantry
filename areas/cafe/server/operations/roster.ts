import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  addShopDays,
  isShopDate,
  shopMinuteText,
  shopWeekday,
  staffDetailsSchema,
  STAFF_PERSON_ID_PATTERN,
  STAFF_SHIFTS_PER_DAY,
  type DayShifts,
  type StaffDetails,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationContext,
  type OperationCardContext,
  type OperationFact,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import {
  readStaffDays,
  readStaffPeople,
  setStaffPeople,
  setStaffShifts,
} from "../data/staff-roster";

/**
 * The shifts and the people of the roster (Plan 102 phase 2), as operations
 * (FND-12).
 */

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

/** What the store of the roster answers to a save that it does not take. */
const SAVE_REFUSALS = {
  staff_roster_changed: {
    status: 409,
    words: {
      en: "Another person changed the roster at the same time.",
      ja: "ほかの人が同時にシフト表を変更しました。",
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
} as const;

export const rosterShiftsSet = defineOperation({
  id: "roster.shifts_set",
  title: { en: "Change the roster", ja: "シフトを変更" },
  description:
    "Set the shifts of people on dates. Each entry of days replaces the shifts of one person on one date: one shift, two shifts for a split day, or an empty list for a day off. " +
    "Read roster_read first, and give personId from it. startsAtMinute and endsAtMinute are minutes from midnight in the shop's time zone: 09:00 is 540 and 17:30 is 1050. A shift ends on the date on which it starts. " +
    "before: null for a change that the person asked for. Give all days of one request in one call: either each day changes, or none. Only when the person asks. It does not add, rename or archive a person: roster_people_set does that.",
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
    ...SAVE_REFUSALS,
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

/** As many people as one save of the page holds. */
const MAX_PEOPLE = 200;
/** A card of more people than this gives the number of the others. */
const MAX_FACT_PEOPLE = 20;

const peopleSchema = Type.Object(
  {
    people: Type.Array(
      Type.Object(
        {
          // Null: a new person. Pantry makes the id.
          personId: orNull(Type.String({ pattern: STAFF_PERSON_ID_PATTERN })),
          before: orNull(staffDetailsSchema),
          after: staffDetailsSchema,
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: MAX_PEOPLE },
    ),
  },
  { additionalProperties: false },
);

const PEOPLE_LABELS = {
  person: { en: "Person", ja: "スタッフ" },
  added: { en: "New person", ja: "新しいスタッフ" },
  shifts: { en: "Shifts from today on", ja: "今日以降のシフト" },
  more: { en: "More people", ja: "ほかのスタッフ" },
} as const satisfies Readonly<Record<string, Words>>;

export const rosterPeopleSet = defineOperation({
  id: "roster.people_set",
  title: { en: "Change the people of the roster", ja: "スタッフを変更" },
  description:
    "Add a person to the staff roster, change the name or the role of a person, archive a person who left, or bring an archived person back, as on the Hours & roster page. " +
    "Each entry of people is one person. after is the whole record: name (as the shop calls the person), role (what the person does, such as Baker; it can be empty) and archived. " +
    "A new person: personId null and archived false. A person of the roster: personId from roster_read, with the name and the role from that read where the person asked for no change. before: null. " +
    "An archived person keeps the past shifts and loses each shift from today on. Give all people of one request in one call: either each one changes, or none. Only when the person asks. It sets no shift: roster_shifts_set does that.",
  input: peopleSchema,
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      /** The id of each person, in the order of the call. */
      personIds: Type.Array(Type.String({ pattern: STAFF_PERSON_ID_PATTERN }), {
        maxItems: MAX_PEOPLE,
      }),
    },
    { additionalProperties: false },
  ),
  check: ({ people }) => {
    const ids = people.flatMap(({ personId }) => personId ?? []);
    return new Set(ids).size === ids.length &&
      people.every(
        ({ before, after }) =>
          after.name.trim().length > 0 &&
          (before === null || before.name.trim().length > 0),
      )
      ? null
      : "staff_people_invalid";
  },
  refusals: {
    staff_people_invalid: {
      status: 422,
      words: {
        en: "Each person needs a name, and one save names a person one time.",
        ja: "スタッフには名前が必要です。1回の保存で同じ人を2回指定できません。",
      },
      agent: "Correct the people and call the tool again.",
    },
    ...SAVE_REFUSALS,
  },
  subject: ({ people }, outcome) => ({
    type: "staff_person",
    id:
      people.length === 1
        ? (outcome?.personIds[0] ?? people[0]?.personId ?? null)
        : null,
  }),
  authority: {
    capability: CAPABILITY_KEYS.rosterSave,
    role: "operator",
    readRole: "operator",
  },
  // A name and a role are text that the people of the roster page read.
  content: {
    scope: "roster:cafe",
    reaches: "organisation",
    readers: "every_member",
  },
  // An archive removes the later shifts of the person, and no step gives
  // them back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "roster_read",
  card: async ({ scope }: OperationCardContext<Env>, { people }) => {
    const stored = await readStaffPeople(scope.database, scope.organisationId);
    const shown = people.slice(0, MAX_FACT_PEOPLE);
    const facts = shown.flatMap(({ personId, after }): OperationFact[] => {
      const person = personId === null ? undefined : stored.get(personId);
      // A name and a role are text, so they are in the values of the card.
      const line: OperationFact = {
        label:
          person === undefined ? PEOPLE_LABELS.added : PEOPLE_LABELS.person,
        before: person === undefined ? null : personText(person),
        after: personText(after),
        written: true,
      };
      return person !== undefined && !person.archived && after.archived
        ? [
            line,
            {
              label: PEOPLE_LABELS.shifts,
              before: null,
              after: { en: "removed", ja: "削除" },
            },
          ]
        : [line];
    });
    return {
      kind: "card",
      facts:
        people.length > shown.length
          ? [
              ...facts,
              {
                label: PEOPLE_LABELS.more,
                before: null,
                after: String(people.length - shown.length),
              },
            ]
          : facts,
    };
  },
  say: {
    en: ({ changed, personIds }) =>
      changed
        ? personIds.length === 1
          ? "The person is saved on the roster."
          : `${String(personIds.length)} people are saved on the roster.`
        : "The roster already had these people.",
    ja: ({ changed, personIds }) =>
      changed
        ? personIds.length === 1
          ? "スタッフを保存しました。"
          : `${String(personIds.length)}人のスタッフを保存しました。`
        : "スタッフはすでにこの内容です。",
  },
  run: async (
    { scope, actor, now, key }: OperationContext<Env>,
    { people },
  ) => {
    // A new person has the id of the call, so a second run of the call
    // finds that person and writes nothing.
    const named = await Promise.all(
      people.map(async (change, index) => ({
        ...change,
        personId: change.personId ?? (await newPersonId(key, index)),
      })),
    );
    const saved = await setStaffPeople(scope.database, {
      organisationId: scope.organisationId,
      people: named,
      userId: actor.member.userId,
      now,
    });
    if (!saved.ok)
      return {
        kind: "refused",
        code:
          saved.error === "staff_roster_invalid"
            ? "staff_people_invalid"
            : saved.error,
      };
    return {
      kind: "done",
      outcome: {
        changed: saved.value.changed,
        personIds: named.map(({ personId }) => personId),
      },
    };
  },
});

function personText({
  name,
  role,
  archived,
}: StaffDetails): OperationFact["after"] {
  const text = role === "" ? name : `${name} · ${role}`;
  return archived
    ? { en: `${text} (archived)`, ja: `${text}（アーカイブ済み）` }
    : text;
}

/** `staff_` and a UUID from the key of the call and the place in its list. */
async function newPersonId(key: string, index: number): Promise<string> {
  const hex = await sha256Hex(`${key}|${String(index)}`);
  return `staff_${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
