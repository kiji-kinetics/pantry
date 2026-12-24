import { isRecord } from "@kiji-kinetics/std";

/**
 * What is left to pay for Kiji AI (BIL-01): the read `ai_balance.read`, as the
 * Billing page and the agent get it. Each amount is in the minor unit of the
 * currency: whole yen, or cents.
 */

/** What a chat, a Slack thread and the operations channel say about an empty balance. */
export const AI_BALANCE_USED_UP =
  "Kiji AI cannot answer, because your shop has used up its Kiji AI balance. The rest of Pantry continues, and new mail and messages wait in the Inbox. To get answers again, an owner or admin can connect your own ChatGPT, Claude or Gemini account under AI account on the Integrations page.";

/** The currencies that Pantry sells in. */
export const AI_CURRENCIES = ["JPY", "USD"] as const;
export type AiCurrency = (typeof AI_CURRENCIES)[number];

export function isAiCurrency(value: unknown): value is AiCurrency {
  return AI_CURRENCIES.some((currency) => currency === value);
}

/** `low`: 80% is used. `used_up`: Kiji AI starts no answer. */
export const AI_BALANCE_STATES = ["ready", "low", "used_up"] as const;
export type AiBalanceState = (typeof AI_BALANCE_STATES)[number];

export type AiBalance = Readonly<{
  state: AiBalanceState;
  currency: AiCurrency;
  leftMinor: number;
  /** All amounts that count now, with their used part. */
  totalMinor: number;
}>;

/** The balance is null while Kiji AI is free for the Organisation. */
export type AiBalanceView = Readonly<{ balance: AiBalance | null }>;

export function parseAiBalanceView(raw: unknown): AiBalanceView {
  if (isRecord(raw) && raw.balance === null) return { balance: null };
  const balance = isRecord(raw) ? raw.balance : undefined;
  const state = isRecord(balance)
    ? AI_BALANCE_STATES.find((one) => one === balance.state)
    : undefined;
  if (
    !isRecord(balance) ||
    state === undefined ||
    !isAiCurrency(balance.currency) ||
    typeof balance.leftMinor !== "number" ||
    typeof balance.totalMinor !== "number"
  )
    throw new Error("The balance of Kiji AI is unavailable.");
  return {
    balance: {
      state,
      currency: balance.currency,
      leftMinor: balance.leftMinor,
      totalMinor: balance.totalMinor,
    },
  };
}
