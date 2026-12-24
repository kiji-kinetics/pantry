import { isRecord } from "@kiji-kinetics/std";
import { isAiCurrency, type AiCurrency } from "./ai-balance.ts";

/**
 * The use of Kiji AI in one month (BIL-01): the read `ai_use.read`, as the
 * Billing page and the agent get it. Each amount is in the minor unit of the
 * currency: whole yen, or cents.
 */

/** The kinds of work that an agent run can do. */
export const AI_WORK = [
  "chat",
  "slack",
  "automation",
  "email",
  "whatsapp",
  "inbox_assistant",
  "receipt",
  "agent_test",
] as const;
export type AiWork = (typeof AI_WORK)[number];

/** Who asked. `automatic`: no person started the work. */
export const AI_USER_KINDS = ["member", "former_member", "automatic"] as const;
type AiUserKind = (typeof AI_USER_KINDS)[number];

/** `closed`: Projects that the reader may not open, added up with no name. */
export const AI_PROJECT_KINDS = ["project", "closed", "none"] as const;
type AiProjectKind = (typeof AI_PROJECT_KINDS)[number];

type Part = Readonly<{
  answers: number;
  amountMinor: number;
  /** The part of the amount of the month, from 0 to 100. */
  sharePercent: number;
}>;

export type AiUseView = Readonly<{
  /** The first moment of the month, and of the month after it. */
  start: string;
  end: string;
  /** Another member than the owner or an admin sees only their own use. */
  of: "organisation" | "you";
  currency: AiCurrency;
  /**
   * `charged`: what the shop paid. `price`: Kiji AI is free for this shop now,
   * and the amounts are what the use would cost.
   */
  amounts: "charged" | "price";
  answers: number;
  amountMinor: number;
  work: Readonly<{
    list: readonly (Part & Readonly<{ work: AiWork }>)[];
    more: boolean;
  }>;
  members: Readonly<{
    list: readonly (Part &
      Readonly<{
        kind: AiUserKind;
        personId: string | null;
        name: string | null;
      }>)[];
    more: boolean;
  }>;
  projects: Readonly<{
    list: readonly (Part &
      Readonly<{
        kind: AiProjectKind;
        projectId: string | null;
        name: string | null;
      }>)[];
    more: boolean;
  }>;
}>;

const UNAVAILABLE = "The use of Kiji AI is unavailable.";

export function parseAiUseView(raw: unknown): AiUseView {
  if (
    !isRecord(raw) ||
    typeof raw.start !== "string" ||
    typeof raw.end !== "string" ||
    (raw.of !== "organisation" && raw.of !== "you") ||
    !isAiCurrency(raw.currency) ||
    (raw.amounts !== "charged" && raw.amounts !== "price") ||
    typeof raw.answers !== "number" ||
    typeof raw.amountMinor !== "number"
  )
    throw new Error(UNAVAILABLE);
  return {
    start: raw.start,
    end: raw.end,
    of: raw.of,
    currency: raw.currency,
    amounts: raw.amounts,
    answers: raw.answers,
    amountMinor: raw.amountMinor,
    work: parts(raw.work, (row) => ({ work: known(AI_WORK, row.work) })),
    members: parts(raw.members, (row) => ({
      kind: known(AI_USER_KINDS, row.kind),
      personId: textOrNull(row.personId),
      name: textOrNull(row.name),
    })),
    projects: parts(raw.projects, (row) => ({
      kind: known(AI_PROJECT_KINDS, row.kind),
      projectId: textOrNull(row.projectId),
      name: textOrNull(row.name),
    })),
  };
}

function parts<Own>(
  raw: unknown,
  own: (row: Readonly<Record<string, unknown>>) => Own,
): Readonly<{ list: readonly (Part & Own)[]; more: boolean }> {
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.list) ||
    typeof raw.more !== "boolean"
  )
    throw new Error(UNAVAILABLE);
  return {
    list: raw.list.map((row: unknown) => {
      if (
        !isRecord(row) ||
        typeof row.answers !== "number" ||
        typeof row.amountMinor !== "number" ||
        typeof row.sharePercent !== "number"
      )
        throw new Error(UNAVAILABLE);
      return {
        ...own(row),
        answers: row.answers,
        amountMinor: row.amountMinor,
        sharePercent: row.sharePercent,
      };
    }),
    more: raw.more,
  };
}

function known<Value extends string>(
  values: readonly Value[],
  value: unknown,
): Value {
  const found = values.find((one) => one === value);
  if (found === undefined) throw new Error(UNAVAILABLE);
  return found;
}

function textOrNull(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw new Error(UNAVAILABLE);
  return value;
}
