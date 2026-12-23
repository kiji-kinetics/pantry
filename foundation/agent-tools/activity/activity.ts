import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import {
  ACTIVITY_STATUSES,
  type ActivityCaller,
  type ActivityReference,
  type ActivityStatus,
} from "@kiji-kinetics/operations/activity";
import type { EventAuthor } from "@kiji-kinetics/operations/activity-events";
import { defineToolFamily, jsonSchema } from "../define-tool";
import { ProposalArgumentError } from "../errors";

/**
 * The read of the activity (FND-12): what people, agents and workflows
 * changed or staged, with the state of each today.
 */

/**
 * `chat`: this chat or thread. `mine`: each chat and thread of the same
 * reader. `organisation`: also the operations of other people and agents on
 * the records that the person may read, and what happened in the shop, on the
 * devices and in the schedules.
 */
const ACTIVITY_SCOPES = ["chat", "mine", "organisation"] as const;
type ActivityScope = (typeof ACTIVITY_SCOPES)[number];

export type ActivityReadRequest = Readonly<{
  scope: ActivityScope;
  status: ActivityStatus | null;
  /** An activity id, or the id that a line names. */
  id: string | null;
  /** Only the lines of one record, for example `roster_week`. */
  subjectType: string | null;
  subjectId: string | null;
  /** Only what this person did, or an agent for this person. */
  personId: string | null;
  /** Milliseconds since the epoch. */
  since: number | null;
  until: number | null;
  limit: number;
}>;

/**
 * What the store of a reference says today. `store` names the record: the
 * action ledger of the Organisation, or the card drafts.
 */
export type ActivityCurrentState =
  | Readonly<{
      store: "action_ledger";
      /** The state of the ledger entry, for example `approval_requested`. */
      state: string;
      /** What the state means for the person. */
      meaning: string;
      verb: string;
      updatedAt: string;
      code?: never;
    }>
  | Readonly<{
      store: "card_draft";
      /** `pending`, `confirmed`, `settled`, `cancelled` or `expired`. */
      state: string;
      meaning: string;
      /** The code of a draft that was refused when the person confirmed it. */
      code: string | null;
      updatedAt: string;
      verb?: never;
    }>
  | Readonly<{
      store: "decision";
      /** `waiting`, `done`, `refused`, `denied`, `expired` or `unknown`. */
      state: string;
      meaning: string;
      /** The code of a step that was refused after the person allowed it. */
      code: string | null;
      updatedAt: string;
      verb?: never;
    }>;

export type ActivityView = Readonly<{
  activityId: string;
  /** When the step started, as an ISO time. */
  at: string;
  /**
   * `page`, `voice` and `person`: a person. `agent`: you, for a person. `app`,
   * `provider`, `device` and `schedule`: no person.
   */
  by: ActivityCaller | EventAuthor;
  /** The person who acted, or for whom the agent acted. */
  person: Readonly<{ personId: string; name: string | null }> | null;
  /** The operation, for example `discount.create`, or null for a tool call. */
  operation: string | null;
  /** The record that the operation changed. Read it with `readWith`. */
  subject: Readonly<{ type: string; id: string | null }> | null;
  readWith: string | null;
  tool: string | null;
  status: ActivityStatus;
  reference: ActivityReference | null;
  /** True for a line of the chat or thread that asks. */
  thisChat: boolean;
  /** True for a call that a Code Mode script made. */
  fromScript: boolean;
  /** Null when no store holds a state for the reference. */
  current: ActivityCurrentState | null;
}>;
export type ActivityList = Readonly<{
  scope: ActivityScope;
  /** The start of the time that the read looked at. Null: from the start. */
  since: string | null;
  lines: readonly ActivityView[];
  /** True when the limit left out older lines. */
  more: boolean;
  /** What did not answer: nobody knows if something happened there. */
  notRead: readonly string[];
}>;

/** What a turn gives to the action tools: the one read of the record. */
export type ActivityToolServices = {
  readonly readActivity: (
    request: ActivityReadRequest,
  ) => Promise<ActivityList>;
};

const defineActivityTool = defineToolFamily<ActivityToolServices>()("activity");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_ID_CHARS = 600;

/**
 * The activity that the person who asks may read. A turn of a person in a
 * Portal chat or a Slack thread offers it.
 */
export const activityRead = defineActivityTool({
  name: "activity_read",
  description:
    "List what happened in Pantry, newest first: who did it (a person on a page or by voice, or you for a person), when, on which record, with the status (done, staged, failed or unknown) and the state of a proposal today. " +
    "Use it when the person asks what you did, what happened, who changed a record, or if something was approved, and before you repeat a change. It reads only. A line names records by id: call its readWith for the values. " +
    "Scope organisation also lists the changes of other people, the changes of the shop (offer.updated is a price), declined payments, device alarms that opened or closed, and the runs of schedules. It looks at the last 7 days, or 90 days for one record; the answer says since. notRead names what did not answer.",
  search: {
    en: "what happened yesterday evening this morning last week, who changed the price, who did it, did the alarm clear, what did the other administrator or a colleague change, changes, history, events, log, what did you do, approved, undone",
    ja: "何がありましたか、何が起きた、昨日の夜、今朝、先週、誰が変えた、変更した人、値段の変更、履歴、出来事、記録、何をしましたか、承認された",
  },
  input: jsonSchema({
    type: "object",
    properties: {
      scope: {
        type: ["string", "null"],
        enum: [...ACTIVITY_SCOPES, null],
        description:
          "chat: this chat or thread (the default). mine: each chat and thread of the same person or channel. organisation: also what other people, agents, devices, schedules and providers did. Use it for what happened and who changed something.",
      },
      status: {
        type: ["string", "null"],
        enum: [...ACTIVITY_STATUSES, null],
        description: "Only the lines with this status, or null.",
      },
      id: textLimit({
        type: ["string", "null"],
        maxLength: MAX_ID_CHARS,
        description:
          "Only the line with this activity id, receipt id, proposal id, decision id or card id, or null.",
      }),
      subjectType: textLimit({
        type: ["string", "null"],
        maxLength: 100,
        description:
          "Only the changes of this type of record, such as product (also its prices), offer, order, discount, roster_week, recipe, shop_hours, menu_board or device, or null.",
      }),
      subjectId: textLimit({
        type: ["string", "null"],
        maxLength: MAX_ID_CHARS,
        description: "Only the changes of the record with this id, or null.",
      }),
      personId: textLimit({
        type: ["string", "null"],
        maxLength: 200,
        description:
          "Only what this person did: the personId of members_read, or null.",
      }),
      since: {
        type: ["string", "null"],
        description: "Only lines at or after this ISO 8601 time, or null.",
      },
      until: {
        type: ["string", "null"],
        description: "Only lines at or before this ISO 8601 time, or null.",
      },
      limit: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: MAX_LIMIT,
        description: `The most lines to return. The default is ${DEFAULT_LIMIT}.`,
      },
    },
    required: [
      "scope",
      "status",
      "id",
      "subjectType",
      "subjectId",
      "personId",
      "since",
      "until",
      "limit",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseActivityReadArgs,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: { kind: "turn", flag: "permissionRequest" },
  unavailable: "the activity is unavailable",
  handler: ({ readActivity }) =>
    readActivity === undefined ? undefined : (request) => readActivity(request),
});

const ARGUMENT_NAMES = new Set([
  "scope",
  "status",
  "id",
  "subjectType",
  "subjectId",
  "personId",
  "since",
  "until",
  "limit",
]);

/** A script may leave out each field: an absent field is null. */
function parseActivityReadArgs(input: unknown): ActivityReadRequest {
  if (!isRecord(input) || Object.keys(input).some(unknownArgument))
    throw new TypeError("activity_read arguments are invalid");
  const scope = input.scope ?? "chat";
  const status = input.status ?? null;
  const id = input.id ?? null;
  const limit = input.limit ?? DEFAULT_LIMIT;
  if (!ACTIVITY_SCOPES.some((entry) => entry === scope))
    throw new ProposalArgumentError(
      "scope must be chat, mine or organisation. Nothing was read.",
    );
  if (status !== null && !ACTIVITY_STATUSES.some((entry) => entry === status))
    throw new ProposalArgumentError(
      "status must be done, staged, failed, unknown or null. Nothing was read.",
    );
  // The schema holds the length limit of the id.
  if (id !== null && (typeof id !== "string" || id.length === 0))
    throw new ProposalArgumentError(
      "id must be one id from an earlier result, or null. Nothing was read.",
    );
  if (
    typeof limit !== "number" ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_LIMIT
  )
    throw new ProposalArgumentError(
      `limit must be a whole number from 1 to ${MAX_LIMIT}, or null. Nothing was read.`,
    );
  return {
    scope: scope as ActivityScope,
    status: status as ActivityStatus | null,
    id,
    subjectType: parseName(input.subjectType, "subjectType"),
    subjectId: parseName(input.subjectId, "subjectId"),
    personId: parseName(input.personId, "personId"),
    since: parseTime(input.since, "since"),
    until: parseTime(input.until, "until"),
    limit,
  };
}

function unknownArgument(name: string): boolean {
  return !ARGUMENT_NAMES.has(name);
}

function parseName(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length === 0)
    throw new ProposalArgumentError(
      `${field} must be a text from an earlier result, or null. Nothing was read.`,
    );
  return value;
}

function parseTime(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(time) || time < 0)
    throw new ProposalArgumentError(
      `${field} must be an ISO 8601 time such as 2026-12-23T09:00:00Z, or null. Nothing was read.`,
    );
  return time;
}
