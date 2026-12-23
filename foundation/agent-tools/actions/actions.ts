import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import {
  AGENT_ACTION_STATUSES,
  type AgentActionEffect,
  type AgentActionReference,
  type AgentActionStatus,
} from "../action-record";
import { defineToolFamily, jsonSchema } from "../define-tool";
import { ProposalArgumentError } from "../errors";

/**
 * The read of the agent's own actions (FND-09): the record of the tool calls
 * that changed or staged something, with the state of each today.
 */

/** `chat`: this chat or thread. `organisation`: each chat of the same reader. */
const AGENT_ACTION_SCOPES = ["chat", "organisation"] as const;
type AgentActionScope = (typeof AGENT_ACTION_SCOPES)[number];

export type AgentActionsReadRequest = Readonly<{
  scope: AgentActionScope;
  status: AgentActionStatus | null;
  /** An action id, or the id that an action names. */
  id: string | null;
  /** Milliseconds since the epoch. */
  since: number | null;
  until: number | null;
  limit: number;
}>;

/**
 * What the store of a reference says today. `store` names the record: the
 * action ledger of the Organisation, or the card drafts.
 */
export type AgentActionCurrentState =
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
    }>;

export type AgentActionView = Readonly<{
  actionId: string;
  /** When the call started, as an ISO time. */
  at: string;
  tool: string;
  effect: AgentActionEffect;
  status: AgentActionStatus;
  reference: AgentActionReference | null;
  /** True for an action of the chat or thread that asks. */
  thisChat: boolean;
  /** True for a call that a Code Mode script made. */
  fromScript: boolean;
  /** Null when no store holds a state for the reference. */
  current: AgentActionCurrentState | null;
}>;

export type AgentActionList = Readonly<{
  scope: AgentActionScope;
  actions: readonly AgentActionView[];
  /** True when the limit left out older actions. */
  more: boolean;
}>;

/** What a turn gives to the action tools: the one read of the record. */
export type AgentActionToolServices = {
  readonly readAgentActions: (
    request: AgentActionsReadRequest,
  ) => Promise<AgentActionList>;
};

const defineActionTool = defineToolFamily<AgentActionToolServices>()("actions");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_ID_CHARS = 600;

/**
 * The record of what the agent did for the person who asks. A turn of a
 * person in a Portal chat or a Slack thread offers it; the handler reads only
 * the lines of that person's own reader.
 */
export const agentActionsRead = defineActionTool({
  name: "agent_actions_read",
  description:
    "List your own earlier actions for the person who asks, newest first: each tool call that changed or staged something, with its status (done, staged, failed or unknown), the id of its receipt, proposal or card, and the state of that proposal or card today (waits, approved and applied, rejected, expired, cancelled, failed). " +
    "Use it when the person asks what you did, if something was approved or applied, or before you repeat a change. It reads only. It holds no record text: read the record itself with its own read tool and the id.",
  input: jsonSchema({
    type: "object",
    properties: {
      scope: {
        type: ["string", "null"],
        enum: [...AGENT_ACTION_SCOPES, null],
        description:
          "chat: this chat or thread (the default). organisation: each chat and thread of the same person or channel.",
      },
      status: {
        type: ["string", "null"],
        enum: [...AGENT_ACTION_STATUSES, null],
        description: "Only the actions with this status, or null.",
      },
      id: textLimit({
        type: ["string", "null"],
        maxLength: MAX_ID_CHARS,
        description:
          "Only the action with this action id, receipt id, proposal id or card id, or null.",
      }),
      since: {
        type: ["string", "null"],
        description: "Only actions at or after this ISO 8601 time, or null.",
      },
      until: {
        type: ["string", "null"],
        description: "Only actions at or before this ISO 8601 time, or null.",
      },
      limit: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: MAX_LIMIT,
        description: `The most actions to return. The default is ${DEFAULT_LIMIT}.`,
      },
    },
    required: ["scope", "status", "id", "since", "until", "limit"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseAgentActionsReadArgs,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: { kind: "turn", flag: "permissionRequest" },
  unavailable: "the action record is unavailable",
  handler: ({ readAgentActions }) =>
    readAgentActions === undefined
      ? undefined
      : (request) => readAgentActions(request),
});

const ARGUMENT_NAMES = new Set([
  "scope",
  "status",
  "id",
  "since",
  "until",
  "limit",
]);

/** A script may leave out each field: an absent field is null. */
function parseAgentActionsReadArgs(input: unknown): AgentActionsReadRequest {
  if (!isRecord(input) || Object.keys(input).some(unknownArgument))
    throw new TypeError("agent_actions_read arguments are invalid");
  const scope = input.scope ?? "chat";
  const status = input.status ?? null;
  const id = input.id ?? null;
  const limit = input.limit ?? DEFAULT_LIMIT;
  if (!AGENT_ACTION_SCOPES.some((entry) => entry === scope))
    throw new ProposalArgumentError(
      "scope must be chat or organisation. Nothing was read.",
    );
  if (
    status !== null &&
    !AGENT_ACTION_STATUSES.some((entry) => entry === status)
  )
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
    scope: scope as AgentActionScope,
    status: status as AgentActionStatus | null,
    id,
    since: parseTime(input.since, "since"),
    until: parseTime(input.until, "until"),
    limit,
  };
}

function unknownArgument(name: string): boolean {
  return !ARGUMENT_NAMES.has(name);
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
