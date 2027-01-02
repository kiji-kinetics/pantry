import type {
  RunBudgetReservation,
  RunBudgetReservationState,
  SessionBudget,
  SessionBudgetAccount,
  SessionBudgetDimension,
  SessionBudgetUsage,
} from "@kiji-kinetics/contracts";
import type {
  acceptRunModelUsage,
  claimRunCapability,
  createSessionBudgetAccount,
  markRunBudgetIndeterminate,
  reconcileExpiredRunBudget,
  reserveRunBudget,
  settleControlledRunCancellation,
  settleRunBudget,
  validateCheckpointBudgetGap,
} from "@kiji-kinetics/agent/actors/agent-session-budget";

import type { Row } from "../support";
import {
  canonical,
  change,
  entryKey,
  rowsIn,
  type Changes,
  type Entries,
  type LedgerTables,
  type Ruling,
} from "./judge";

const ACCOUNT = "session_budget_account";
const RESERVATIONS = "session_budget_reservation";
const EVENTS = "session_budget_event";
const STOP_GRACE_MS = 60_000;
const PREPARATION_CLAIM = "attachment_preparation:message.attachment.inspect:";
const NO_USAGE: SessionBudgetUsage = {
  tokens: 0,
  activeWallMs: 0,
  capabilityCalls: 0,
};

export const SESSION_TABLES: LedgerTables = {
  [ACCOUNT]: ["singleton"],
  [RESERVATIONS]: ["reservation_id"],
  [EVENTS]: ["sequence"],
};

type Input<Operation extends (...args: never[]) => unknown> =
  Parameters<Operation>[1];
export type RunInput = Omit<Input<typeof reserveRunBudget>, "turnId">;
type CreateInput = Input<typeof createSessionBudgetAccount>;
type ReserveInput = Input<typeof reserveRunBudget>;
type UsageInput = Input<typeof acceptRunModelUsage>;
type ClaimInput = Input<typeof claimRunCapability>;
type MarkInput = Input<typeof markRunBudgetIndeterminate>;
type SettleInput = Input<typeof settleRunBudget>;
type CancelInput = Input<typeof settleControlledRunCancellation>;
type ExpireInput = Input<typeof reconcileExpiredRunBudget>;
type GapInput = Input<typeof validateCheckpointBudgetGap>;

type OpenAccount = Extract<SessionBudgetAccount, { kind: "open" }>;
type Identity = Readonly<{
  organisationId: string;
  sessionId: string;
  operationId: string;
  now: number;
}>;
type HeldRun = Exclude<RunBudgetReservationState, { kind: "none" }>;
type EventRow = Readonly<{ kind: string; payload: unknown }>;

const ACCOUNT_KEY = entryKey(ACCOUNT, 1);

const parsed = (row: Row | undefined, column: string): unknown =>
  JSON.parse(String(row?.[column]));

export function accountIn(entries: Entries): SessionBudgetAccount | undefined {
  const row = entries.get(ACCOUNT_KEY);
  if (row === undefined) return undefined;
  const common = {
    budget: parsed(row, "budget_json") as SessionBudget,
    usage: parsed(row, "usage_json") as SessionBudgetUsage,
    usageCursor: Number(row.usage_cursor),
  };
  return row.exhaustion_json === null
    ? {
        ...common,
        kind: "open",
        reservation: parsed(
          row,
          "reservation_json",
        ) as RunBudgetReservationState,
      }
    : ({
        ...common,
        kind: "exhausted",
        exhaustion: parsed(row, "exhaustion_json"),
        reservation: { kind: "none" },
      } as SessionBudgetAccount);
}

export const eventsIn = (entries: Entries): readonly Row[] =>
  [...rowsIn(entries, EVENTS)].sort(
    (left, right) => Number(left.sequence) - Number(right.sequence),
  );

const same = (left: unknown, right: unknown) =>
  canonical(left) === canonical(right);

const plus = (
  left: SessionBudgetUsage,
  right: SessionBudgetUsage,
  sign: 1 | -1 = 1,
): SessionBudgetUsage => ({
  tokens: left.tokens + sign * right.tokens,
  activeWallMs: left.activeWallMs + sign * right.activeWallMs,
  capabilityCalls: left.capabilityCalls + sign * right.capabilityCalls,
});

const isLess = (left: SessionBudgetUsage, right: SessionBudgetUsage) =>
  left.tokens < right.tokens ||
  left.activeWallMs < right.activeWallMs ||
  left.capabilityCalls < right.capabilityCalls;

const request = (input: object) => canonical({ ...input, now: null });

const WITHOUT_ACCOUNT = {
  budget_account_missing: true,
} as const;

export class SessionAccountRules {
  readonly #answered = new Map<
    string,
    Readonly<{
      what: string;
      contentOf: (input: RunInput) => string;
      content: string;
      answer: unknown;
    }>
  >();

  create(input: CreateInput, before: Entries): Ruling {
    const account = accountIn(before);
    const row = before.get(ACCOUNT_KEY);
    const { budgetRevision, maxTokens, maxWallMs, maxToolCalls } = input.budget;
    const budget = { budgetRevision, maxTokens, maxWallMs, maxToolCalls };
    const opened: OpenAccount = {
      kind: "open",
      budget,
      usage: NO_USAGE,
      usageCursor: 0,
      reservation: { kind: "none" },
    };
    return {
      refusals: {
        budget_account_conflict:
          account !== undefined &&
          (isOther(row, input) || !same(account.budget, budget)),
      },
      ...(account === undefined && {
        changes: this.#written(before, input, opened, {
          kind: "SessionBudgetInitialized",
          payload: { account: opened },
        }),
      }),
      isAnswer: isAccount,
    };
  }

  read(input: Omit<Identity, "operationId" | "now">, before: Entries): Ruling {
    return {
      refusals: this.#account(input, before).refusals,
      isAnswer: isAccount,
    };
  }

  reserve(input: ReserveInput, before: Entries): Ruling {
    return this.#once("reserve", input, before, (account) => {
      const allowance = {
        tokens: account.budget.maxTokens - account.usage.tokens,
        activeWallMs: account.budget.maxWallMs,
        capabilityCalls:
          account.budget.maxToolCalls - account.usage.capabilityCalls,
      };
      const reservation: RunBudgetReservation = {
        reservationId: input.reservationId,
        runId: input.runId,
        turnId: input.turnId,
        runtimeGeneration: input.runtimeGeneration,
        turnLeaseGeneration: input.turnLeaseGeneration,
        budgetRevision: input.budgetRevision,
        allowance,
        acceptedAt: input.now,
        deadlineAt: input.now + allowance.activeWallMs,
      };
      return {
        refusals: {
          budget_reservation_conflict: account.reservation.kind !== "none",
          budget_idempotency_conflict:
            input.reservationId !==
            `reservation_${input.sessionId}_${input.runId}_${input.runtimeGeneration}_${input.turnLeaseGeneration}_${input.budgetRevision}`,
          budget_exhausted:
            account.reservation.kind === "none" &&
            (allowance.tokens === 0 ||
              (allowance.capabilityCalls === 0 &&
                input.continuesTurn !== true)) &&
            this.#exhausted(
              before,
              input,
              account,
              account.usage,
              allowance.tokens === 0 ? "tokens" : "capability_calls",
            ),
        },
        answer: reservation,
        changes: this.#written(
          before,
          input,
          {
            ...account,
            reservation: {
              kind: "active",
              reservation,
              acceptedUsage: NO_USAGE,
            },
          },
          { kind: "RunBudgetReserved", payload: { reservation } },
        ),
      };
    });
  }

  report(input: UsageInput, before: Entries): Ruling {
    return this.#once("report", input, before, (account) => {
      const held = heldIn(account);
      const usage = usageAt(input, held, input.afterRunEnded === true);
      const next = charged(account, held, usage);
      return {
        refusals: {
          ...runRefusals(held, input),
          ...this.#usageRefusals(before, input, account, usage),
          budget_reservation_indeterminate: held?.kind === "indeterminate",
        },
        answer: next,
        contentOf: (repeated) =>
          request({
            ...repeated,
            usage: usageAt(
              { ...(repeated as UsageInput), now: input.now },
              held,
              input.afterRunEnded === true,
            ),
          }),
        changes: this.#written(before, input, next, {
          kind: "RunBudgetUsageAccepted",
          payload: { account: next },
        }),
      };
    });
  }

  claim(input: ClaimInput, before: Entries): Ruling {
    return this.#once("claim", input, before, (account) => {
      const held = heldIn(account);
      const usage = plus(held?.acceptedUsage ?? NO_USAGE, {
        ...NO_USAGE,
        capabilityCalls: 1,
      });
      const claim = {
        kind: "accepted",
        claimId: input.claimId,
        reservationId: input.reservationId,
        usage,
      };
      return {
        refusals: {
          ...runRefusals(held, input),
          budget_reservation_indeterminate: held?.kind === "indeterminate",
          budget_tool_calls_spent:
            held?.kind === "active" &&
            usage.capabilityCalls > held.reservation.allowance.capabilityCalls,
        },
        answer: claim,
        repeated: { ...claim, kind: "duplicate" },
        changes: this.#written(before, input, charged(account, held, usage), {
          kind: "RunCapabilityClaimed",
          payload: {
            claim: {
              ...claim,
              runId: input.runId,
              runtimeGeneration: input.runtimeGeneration,
              turnLeaseGeneration: input.turnLeaseGeneration,
              budgetRevision: input.budgetRevision,
            },
          },
        }),
      };
    });
  }

  mark(input: MarkInput, before: Entries): Ruling {
    return this.#once("mark", input, before, (account) => {
      const held = heldIn(account);
      const next: OpenAccount = {
        ...account,
        reservation: {
          kind: "indeterminate",
          reservation: held?.reservation as RunBudgetReservation,
          acceptedUsage: held?.acceptedUsage ?? NO_USAGE,
          reason: input.reason,
        },
      };
      return {
        refusals: {
          ...runRefusals(held, input),
          budget_reservation_indeterminate: held?.kind === "indeterminate",
        },
        answer: this.#numbered(before, next),
        changes: this.#written(before, input, next, {
          kind: "RunBudgetMarkedIndeterminate",
          payload: { account: this.#numbered(before, next) },
        }),
      };
    });
  }

  settle(
    input: SettleInput,
    kind: "RunBudgetSettled" | "RunBudgetReconciled",
    before: Entries,
  ): Ruling {
    return this.#once(kind, input, before, (account) => {
      const held = heldIn(account);
      const usage = usageAt(input, held, true);
      const next = this.#numbered(before, {
        ...charged(account, held, usage),
        reservation: { kind: "none" },
      });
      return {
        refusals: {
          ...runRefusals(held, input),
          ...this.#usageRefusals(before, input, account, usage),
          budget_reservation_indeterminate:
            held?.kind === "indeterminate" && kind === "RunBudgetSettled",
        },
        answer: next,
        changes: this.#written(before, input, next, {
          kind,
          payload: {
            account: next,
            runId: input.runId,
            reservationId: input.reservationId,
            runtimeGeneration: input.runtimeGeneration,
            turnLeaseGeneration: input.turnLeaseGeneration,
            budgetRevision: input.budgetRevision,
            usage: input.usage,
            outcome: input.outcome,
          },
        }),
      };
    });
  }

  cancel(input: CancelInput, before: Entries): Ruling {
    const { account, refusals } = this.#account(input, before);
    if (account?.kind === "open" && account.reservation.kind !== "none")
      return this.settle(
        {
          ...input,
          operationId: `budget_cancel_${input.runId}`,
          usage: account.reservation.acceptedUsage,
          outcome: "cancelled",
        },
        account.reservation.kind === "active"
          ? "RunBudgetSettled"
          : "RunBudgetReconciled",
        before,
      );
    return {
      refusals: {
        ...refusals,
        budget_exhausted: account?.kind === "exhausted",
      },
      isAnswer: isAccount,
    };
  }

  expire(input: ExpireInput, before: Entries): Ruling {
    const { account, refusals } = this.#account(input, before);
    const held = account?.kind === "open" ? heldIn(account) : undefined;
    const event = eventOf(before, input.operationId);
    if (account?.kind !== "open" || held === undefined)
      return {
        refusals: {
          ...refusals,
          budget_operation_conflict:
            event !== undefined && event.kind !== "SessionBudgetExhausted",
          budget_exhausted: event?.kind === "SessionBudgetExhausted",
        },
        isAnswer: isAccount,
      };
    const run = { ...held.reservation, ...input };
    const spent = plus(
      plus(account.usage, {
        ...NO_USAGE,
        activeWallMs: held.reservation.allowance.activeWallMs,
      }),
      { ...NO_USAGE, activeWallMs: held.acceptedUsage.activeWallMs },
      -1,
    );
    return {
      refusals: {
        ...refusals,
        budget_operation_conflict: event !== undefined,
        budget_reservation_indeterminate: held.kind === "indeterminate",
        budget_deadline_not_elapsed:
          held.kind === "active" &&
          input.now < held.reservation.deadlineAt + STOP_GRACE_MS,
        budget_exhausted:
          held.kind === "active" &&
          input.now >= held.reservation.deadlineAt + STOP_GRACE_MS &&
          this.#exhausted(before, run, account, spent, "active_wall_ms"),
      },
    };
  }

  gap(
    input: GapInput,
    usageAtCheckpoint: SessionBudgetUsage,
    before: Entries,
  ): Ruling {
    const account = accountIn(before);
    const events = eventsIn(before)
      .filter(({ sequence }) => Number(sequence) > input.checkpointUsageCursor)
      .map(({ kind, payload }): EventRow => ({
        kind: String(kind),
        payload: JSON.parse(String(payload)),
      }));
    const isFreshRun =
      account?.kind === "open" &&
      account.reservation.kind === "active" &&
      account.reservation.reservation.runId === input.activeRunId &&
      account.reservation.reservation.reservationId ===
        input.activeReservationId &&
      same(account.reservation.acceptedUsage, NO_USAGE) &&
      account.budget.budgetRevision === input.budgetRevision;
    return {
      refusals: {
        budget_reservation_lease_conflict:
          !isFreshRun ||
          !usedNoModel(events) ||
          !same(input.checkpointUsage, usageAtCheckpoint),
      },
      isAnswer: (value) => value === null,
    };
  }

  #once(
    what: string,
    input: RunInput,
    before: Entries,
    rule: (account: OpenAccount) => Readonly<{
      refusals: Ruling["refusals"];
      answer: unknown;
      repeated?: unknown;
      changes: Changes;
      contentOf?: (input: RunInput) => string;
    }>,
  ): Ruling {
    const event = eventOf(before, input.operationId);
    const { account, refusals } = this.#account(input, before);
    const isExhausted = account?.kind === "exhausted";
    if (event !== undefined) {
      const first = this.#answered.get(input.operationId);
      const isSame =
        first?.what === what && first.content === first.contentOf(input);
      return {
        refusals: {
          budget_operation_conflict: !isSame,
          budget_exhausted: event.kind === "SessionBudgetExhausted",
        },
        isAnswer: (value) => same(value, first?.answer),
      };
    }
    if (account?.kind !== "open")
      return { refusals: { ...refusals, budget_exhausted: isExhausted } };
    const ruling = rule(account);
    const { contentOf = request } = ruling;
    const number = this.#numbered(before, account).usageCursor;
    const answer = isOpenAccount(ruling.answer)
      ? { ...ruling.answer, usageCursor: number }
      : ruling.answer;
    this.#answered.set(input.operationId, {
      what,
      contentOf,
      content: contentOf(input),
      answer: ruling.repeated ?? answer,
    });
    return {
      refusals: {
        ...ruling.refusals,
        ...refusals,
        budget_reservation_lease_conflict:
          ruling.refusals.budget_reservation_lease_conflict === true ||
          account.budget.budgetRevision !== input.budgetRevision,
      },
      changes: ruling.changes,
      isAnswer: (value) => same(value, answer),
    };
  }

  #account(
    input: Omit<Identity, "operationId" | "now">,
    before: Entries,
  ): Readonly<{
    account: SessionBudgetAccount | undefined;
    refusals: Readonly<Record<string, boolean>>;
  }> {
    const account = accountIn(before);
    return {
      account,
      refusals:
        account === undefined
          ? WITHOUT_ACCOUNT
          : {
              budget_account_conflict: isOther(before.get(ACCOUNT_KEY), input),
            },
    };
  }

  #usageRefusals(
    before: Entries,
    input: RunInput,
    account: OpenAccount,
    usage: SessionBudgetUsage,
  ): Ruling["refusals"] {
    const held = heldIn(account);
    if (held === undefined) return {};
    const isLower = isLess(usage, held.acceptedUsage);
    const next = charged(account, held, usage);
    const isOverTokens = next.usage.tokens > account.budget.maxTokens;
    const isOverCalls =
      next.usage.capabilityCalls > account.budget.maxToolCalls;
    const isOverTime =
      usage.activeWallMs > held.reservation.allowance.activeWallMs;
    return {
      budget_usage_not_monotonic: isLower,
      budget_exhausted:
        !isLower &&
        (isOverTime ||
          ((isOverTokens || isOverCalls) &&
            this.#exhausted(
              before,
              input,
              account,
              next.usage,
              isOverTokens ? "tokens" : "capability_calls",
            ))),
    };
  }

  #exhausted(
    before: Entries,
    input: RunInput,
    account: OpenAccount,
    usage: SessionBudgetUsage,
    dimension: SessionBudgetDimension,
  ): Changes {
    const next = this.#numbered(before, {
      kind: "exhausted",
      budget: account.budget,
      usage,
      usageCursor: 0,
      exhaustion: {
        exhaustionId: `exhaustion_${input.sessionId}_${input.runId}_${dimension}`,
        dimension,
        runId: input.runId,
        observedUsage: usage,
        exhaustedAt: input.now,
      },
      reservation: { kind: "none" },
    });
    return this.#written(before, input, next, {
      kind: "SessionBudgetExhausted",
      payload: { account: next },
    });
  }

  #numbered<Account extends SessionBudgetAccount>(
    before: Entries,
    account: Account,
  ): Account {
    return { ...account, usageCursor: eventsIn(before).length };
  }

  #written(
    before: Entries,
    input: Identity & Partial<RunInput>,
    account: SessionBudgetAccount,
    event: Readonly<{ kind: string; payload: object }>,
  ): Changes {
    const sequence = eventsIn(before).length;
    const payload = {
      kind: event.kind,
      ...Object.fromEntries(
        Object.entries(event.payload).map(([field, value]) => [
          field,
          field === "account"
            ? { ...(value as SessionBudgetAccount), usageCursor: sequence }
            : (value as unknown),
        ]),
      ),
    };
    const held = account.kind === "open" ? heldIn(account) : undefined;
    return change(
      [
        ACCOUNT_KEY,
        {
          singleton: 1,
          organisation_id: input.organisationId,
          session_id: input.sessionId,
          budget_json: canonical(account.budget),
          usage_json: canonical(account.usage),
          usage_cursor: sequence,
          state_kind: account.kind,
          exhaustion_json:
            account.kind === "exhausted" ? canonical(account.exhaustion) : null,
          reservation_json: canonical(account.reservation),
          updated_at: input.now,
        },
      ],
      [
        entryKey(EVENTS, sequence),
        {
          sequence,
          event_id: `budget_event_${input.sessionId}_${input.operationId}`,
          operation_id: input.operationId,
          organisation_id: input.organisationId,
          session_id: input.sessionId,
          run_id: input.runId ?? null,
          reservation_id: input.reservationId ?? null,
          kind: event.kind,
          payload: canonical(payload),
          at: input.now,
        },
      ],
      ...[...before.keys()]
        .filter(
          (key) => key.startsWith(`${RESERVATIONS}/`) && held === undefined,
        )
        .map((key) => [key, null] as const),
      ...(held === undefined
        ? []
        : [
            [
              entryKey(RESERVATIONS, held.reservation.reservationId),
              {
                reservation_id: held.reservation.reservationId,
                organisation_id: input.organisationId,
                session_id: input.sessionId,
                run_id: held.reservation.runId,
                state_kind: held.kind,
                reservation_json: canonical(held.reservation),
                accepted_usage_json: canonical(held.acceptedUsage),
                reason: held.kind === "indeterminate" ? held.reason : null,
                updated_at: input.now,
              },
            ] as const,
          ]),
    );
  }
}

const isAccount = (value: unknown, after: Entries) =>
  same(value, accountIn(after));

const isOpenAccount = (value: unknown): value is OpenAccount =>
  (value as Partial<OpenAccount>).usageCursor !== undefined;

const isOther = (
  row: Row | undefined,
  input: Omit<Identity, "operationId" | "now">,
) =>
  row?.organisation_id !== input.organisationId ||
  row.session_id !== input.sessionId;

const eventOf = (entries: Entries, operationId: string) =>
  eventsIn(entries).find(({ operation_id }) => operation_id === operationId);

const heldIn = (account: OpenAccount): HeldRun | undefined =>
  account.reservation.kind === "none" ? undefined : account.reservation;

const runRefusals = (held: HeldRun | undefined, input: RunInput) => ({
  budget_reservation_missing: held === undefined,
  budget_reservation_lease_conflict:
    held !== undefined &&
    (held.reservation.reservationId !== input.reservationId ||
      held.reservation.runId !== input.runId ||
      held.reservation.runtimeGeneration !== input.runtimeGeneration ||
      held.reservation.turnLeaseGeneration !== input.turnLeaseGeneration),
});

function usageAt(
  input: Pick<UsageInput, "usage" | "now">,
  held: HeldRun | undefined,
  hasEnded: boolean,
): SessionBudgetUsage {
  const ranMs = input.now - (held?.reservation.acceptedAt ?? input.now);
  const activeWallMs = Math.max(input.usage.activeWallMs, ranMs, 0);
  const longestMs = held?.reservation.allowance.activeWallMs ?? 0;
  return {
    ...input.usage,
    activeWallMs: hasEnded ? Math.min(activeWallMs, longestMs) : activeWallMs,
  };
}

const charged = (
  account: OpenAccount,
  held: HeldRun | undefined,
  usage: SessionBudgetUsage,
): OpenAccount => ({
  ...account,
  usage: plus(plus(account.usage, usage), held?.acceptedUsage ?? NO_USAGE, -1),
  ...(held !== undefined && {
    reservation: {
      kind: "active",
      reservation: held.reservation,
      acceptedUsage: usage,
    },
  }),
});

function usedNoModel(events: readonly EventRow[]): boolean {
  let claims = 0;
  return (
    events[0]?.kind === "RunBudgetReserved" &&
    events.every(({ kind, payload }) => {
      switch (kind) {
        case "RunBudgetReserved":
          claims = 0;
          return true;
        case "RunCapabilityClaimed": {
          const { claim } = payload as {
            claim: { claimId: string; usage: SessionBudgetUsage };
          };
          claims += 1;
          return (
            claim.claimId.startsWith(PREPARATION_CLAIM) &&
            same(claim.usage, { ...NO_USAGE, capabilityCalls: claims })
          );
        }
        case "RunBudgetMarkedIndeterminate":
          return true;
        case "RunBudgetSettled":
        case "RunBudgetReconciled": {
          const { usage, outcome } = payload as Pick<
            SettleInput,
            "usage" | "outcome"
          >;
          return (
            same(usage, { ...NO_USAGE, capabilityCalls: claims }) &&
            (claims === 0 ? outcome !== "succeeded" : outcome === "cancelled")
          );
        }
        default:
          return false;
      }
    })
  );
}
