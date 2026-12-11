import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";

import {
  defineBooksTool,
  type LedgerEntryReverseRequest,
  type LedgerReadRequest,
} from "./services";

/** The books of the Books page for the Portal chat agent (Plan 110). */

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const ENTRY_ID = /^ent_[0-9a-f]{32}$/u;

export const ledgerRead = defineBooksTool({
  name: "ledger_read",
  description:
    "Read the books of the shop, as the Books page shows them. Only an admin or the owner may read them. view overview: the setup, the chart of accounts and the months with their state and entry count. " +
    "view trial_balance: the 残高試算表 of month (YYYY-MM): for each account the balance before the month, the debits, the credits and the balance after it. " +
    "view account_ledger: the 総勘定元帳 of accountCode in month, with a running balance. view entries: each entry of month with its lines. " +
    "view source: the entries of one source (sourceKind and sourceId), such as a reversal and its replacement. Amounts are yen, with tax. Do not post amounts to a Slack channel.",
  input: Type.Object(
    {
      view: Type.Union([
        Type.Literal("overview"),
        Type.Literal("trial_balance"),
        Type.Literal("account_ledger"),
        Type.Literal("entries"),
        Type.Literal("source"),
      ]),
      month: Type.Union([
        textLimit(Type.String({ maxLength: 7 })),
        Type.Null(),
      ]),
      accountCode: Type.Union([
        textLimit(Type.String({ maxLength: 64 })),
        Type.Null(),
      ]),
      sourceKind: Type.Union([
        textLimit(Type.String({ maxLength: 64 })),
        Type.Null(),
      ]),
      sourceId: Type.Union([
        textLimit(Type.String({ maxLength: 128 })),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerReadRequest => {
    const month = () => {
      if (input.month === null || !MONTH.test(input.month))
        throw new ProposalArgumentError(
          `ledger_read view ${input.view} needs month as YYYY-MM, such as 2026-12.`,
        );
      return input.month;
    };
    switch (input.view) {
      case "overview":
        return { view: "overview" };
      case "trial_balance":
        return { view: "trial_balance", month: month() };
      case "entries":
        return { view: "entries", month: month() };
      case "account_ledger":
        if (input.accountCode === null || !CODE.test(input.accountCode))
          throw new ProposalArgumentError(
            "ledger_read view account_ledger needs accountCode, a code of the chart such as cash. Read view overview for the chart.",
          );
        return {
          view: "account_ledger",
          month: month(),
          accountCode: input.accountCode,
        };
      case "source":
        if (
          input.sourceKind === null ||
          !CODE.test(input.sourceKind) ||
          input.sourceId === null ||
          input.sourceId.length === 0
        )
          throw new ProposalArgumentError(
            "ledger_read view source needs sourceKind and sourceId, as an entry names them.",
          );
        return {
          view: "source",
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
        };
    }
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksLedgerRead,
  },
  unavailable: "the books read is unavailable",
  handler: ({ readLedger }) =>
    readLedger === undefined ? undefined : (request) => readLedger(request),
});

export const ledgerEntryReverse = defineBooksTool({
  name: "ledger_entry_reverse",
  description:
    "Propose the reversal of one entry of the books. It changes nothing: an admin or the owner who asked confirms on a card, and then the books get a new entry with each line on the other side. The first entry stays. " +
    "Give entryId (ent_…) from ledger_read and reason, the person's words for why. A reversal cannot be reversed, and an entry has one reversal.",
  input: Type.Object(
    {
      entryId: textLimit(Type.String({ maxLength: 64 })),
      reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerEntryReverseRequest => {
    if (!ENTRY_ID.test(input.entryId))
      throw new ProposalArgumentError(
        "ledger_entry_reverse needs entryId as ledger_read gives it, such as ent_ and 32 hex digits.",
      );
    return { entryId: input.entryId, reason: input.reason.trim() };
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksEntryReverse,
  },
  directOnly: true,
  unavailable: "the reversal of an entry is unavailable",
  handler: ({ proposeEntryReverse }) =>
    proposeEntryReverse === undefined
      ? undefined
      : (request) => proposeEntryReverse(request),
});
