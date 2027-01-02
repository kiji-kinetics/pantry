import {
  invalidateTypeSafeEvaluations,
  releaseTypeSafeEvaluation,
  replayTypeSafeEvaluation,
  reserveTypeSafeEvaluation,
  settleTypeSafeEvaluation,
  type TypeSafeUsageAuthority,
  type TypeSafeUsageLimits,
} from "@kiji-kinetics/agent/typesafe/evaluation-ledger";
import {
  readDailyTypeSafeUsage,
  type TypeSafePurpose,
} from "@kiji-kinetics/agent/typesafe/usage-store";
import {
  HOUR,
  type SeededRandom,
  type SimulatedActor,
} from "@kiji-kinetics/std/simulation";

import type { Row } from "../support";
import {
  currentFunding,
  invalidateRuling,
  releaseRuling,
  replayRuling,
  reserveRuling,
  settleRuling,
  usageOn,
  type EvaluationRequest,
  type EvaluationResult,
  EVALUATIONS,
} from "./evaluations";
import {
  change,
  entryKey,
  type Entries,
  type Outcome,
  type Ruling,
} from "./judge";
import { digest, readDamaged, send, untilRush, type Damage } from "./requests";
import type { Bakery, BudgetsWorld } from "./world";

const PURPOSES = [
  "case_context_discovery_relationship",
  "mail_classification",
] as const satisfies readonly TypeSafePurpose[];
const MOST_TOKENS = 8_192;
const MOST_BYTES = 24_576;

type Policies = Map<TypeSafePurpose, TypeSafeUsageAuthority>;

function limitsFrom(random: SeededRandom): TypeSafeUsageLimits {
  const reservationMicrousd = random.pick([1_000, 200_000, 500_000]);
  const requestTimeoutMs = random.pick([500, 5_000, 10_000]);
  const roomy: TypeSafeUsageLimits = {
    maxEvaluations: 200,
    maxConcurrentEvaluations: 7,
    maxInputBytes: 200 * MOST_BYTES,
    maxInputTokens: 200 * MOST_TOKENS,
    maxWallMs: 2_000_000,
    maxCostMicrousd: 10_000_000,
    reservationMicrousd,
    requestTimeoutMs,
  };
  return {
    ...roomy,
    ...random.pick<Partial<TypeSafeUsageLimits>>([
      {},
      { maxEvaluations: 3 },
      { maxConcurrentEvaluations: 1 },
      { maxConcurrentEvaluations: 2 },
      { maxInputBytes: 2 * MOST_BYTES },
      { maxInputTokens: 2 * MOST_TOKENS },
      { maxWallMs: 3 * requestTimeoutMs },
      { maxCostMicrousd: 3 * reservationMicrousd },
    ]),
  };
}

function fundingFrom(funding: string) {
  const [kind, revision] = funding.split("/");
  return kind === "organisation_byo"
    ? { kind, connectionRevision: Number(revision) }
    : ({ kind: "pantry_platform" } as const);
}

function policyFrom(
  random: SeededRandom,
  bakery: Bakery,
  revision: number,
): TypeSafeUsageAuthority {
  return random.chance(0.1)
    ? { kind: "inactive", revision }
    : {
        kind: "active",
        revision,
        funding: fundingFrom(currentFunding(bakery.judge.entries)),
        limits: limitsFrom(random),
      };
}

export function startEvaluations(world: BudgetsWorld, bakery: Bakery): void {
  const { simulation } = world;
  const policies: Policies = new Map(
    PURPOSES.map((purpose) => [
      purpose,
      policyFrom(simulation.random(`${bakery.name}/${purpose}`), bakery, 1),
    ]),
  );
  simulation.start(`${bakery.name}/evaluator`, 2, HOUR, (actor) =>
    evaluate(world, bakery, policies, actor),
  );
  simulation.start(`${bakery.name}/owner`, 1, HOUR, (actor) =>
    changePolicies(world, bakery, policies, actor),
  );
}

async function evaluate(
  world: BudgetsWorld,
  bakery: Bakery,
  policies: Policies,
  actor: SimulatedActor,
): Promise<void> {
  const { simulation } = world;
  const { name, random } = actor;
  for (let burst = 1; await untilRush(world, actor, 8 * HOUR); burst += 1) {
    await Promise.all(
      Array.from({ length: random.pick([1, 1, 2, 3, 7]) }, async (_, index) => {
        const purpose = random.pick(PURPOSES);
        const policy = policies.get(purpose);
        if (policy === undefined) return;
        const evaluation = new Evaluation(world, bakery, policies, random, {
          organisationId: bakery.organisationId,
          purpose,
          evaluationId: `${name}_${burst}_${index}`.replaceAll("/", "_"),
          requestDigest: digest(`${name}/${burst}/${index}`),
          policyRevision: policy.revision + random.pick([0, 0, 0, 0, 0, 0, 1]),
          inputBytes: random.pick([1, 4_000, MOST_BYTES]),
          reservedInputTokens: random.pick([1, 1_000, MOST_TOKENS]),
          disclosureDecisionDigest: digest("decision"),
          now: simulation.nowMs(),
        });
        await evaluation.run();
      }),
    );
  }
}

class Evaluation {
  readonly #world: BudgetsWorld;
  readonly #bakery: Bakery;
  readonly #policies: Policies;
  readonly #random: SeededRandom;
  readonly #input: EvaluationRequest;

  constructor(
    world: BudgetsWorld,
    bakery: Bakery,
    policies: Policies,
    random: SeededRandom,
    input: EvaluationRequest,
  ) {
    this.#world = world;
    this.#bakery = bakery;
    this.#policies = policies;
    this.#random = random;
    this.#input = input;
  }

  async run(): Promise<void> {
    const random = this.#random;
    const { simulation } = this.#world;
    if (random.chance(0.1)) await this.#reserve(this.#broken());
    const [first] = await Promise.all([
      this.#reserve(this.#input),
      ...(random.chance(0.3) ? [this.#reserve(this.#input)] : []),
    ]);
    if (first?.ok === true && random.chance(0.3))
      await this.#reserve(
        random.chance(0.5)
          ? { ...this.#input, requestDigest: digest("other") }
          : { ...this.#input, disclosureDecisionDigest: digest("other") },
      );
    if (random.chance(0.1)) await this.#replayDamaged();
    if (random.chance(0.1)) return;
    const leftMs = Number(this.#row()?.expires_at) - simulation.nowMs();
    if (random.chance(0.2) && leftMs > 0) {
      await simulation.sleep(leftMs, this.#input.evaluationId);
      await this.#reserve({
        ...this.#input,
        evaluationId: `${this.#input.evaluationId}_next`,
        requestDigest: digest(`${this.#input.evaluationId}/next`),
        policyRevision: this.#policy().revision,
        now: simulation.nowMs(),
      });
    } else
      await simulation.sleep(
        random.pick([10, 1_000, 5_000, 12_000]),
        this.#input.evaluationId,
      );
    if (random.chance(0.1)) {
      await this.#release(digest("other"));
      await this.#release(this.#input.requestDigest);
      return;
    }
    const result = this.#result();
    await Promise.all([
      this.#settle(result),
      ...(random.chance(0.3) ? [this.#settle(result)] : []),
    ]);
    if (random.chance(0.2)) await this.#settle(this.#result());
    if (random.chance(0.2)) await this.#settle(result, digest("other"));
    if (random.chance(0.1)) await this.#release(this.#input.requestDigest);
    await this.#replay(this.#input.requestDigest);
    if (random.chance(0.1)) await this.#replayDamaged();
    if (random.chance(0.2)) await this.#replay(digest("other"));
  }

  #row(): Row | undefined {
    const { purpose, evaluationId } = this.#input;
    return this.#bakery.judge.entries.get(
      entryKey(EVALUATIONS, purpose, evaluationId),
    );
  }

  #result(): EvaluationResult {
    const random = this.#random;
    const reserved = this.#policy().limits?.reservationMicrousd ?? 1_000;
    const tokens = this.#input.reservedInputTokens;
    if (random.chance(0.2))
      return { ok: false, error: { code: "jev_unavailable" } };
    const value = {
      inputTokens: random.pick([0, tokens, tokens, tokens + 1]),
      outputTokens: random.pick([0, 50]),
      estimatedCostMicrousd: random.pick([0, reserved, reserved, reserved + 1]),
    };
    const wrong = random.pick(Object.keys(value));
    return {
      ok: true,
      value: random.chance(0.1) ? { ...value, [wrong]: -1 } : value,
    };
  }

  #broken(): EvaluationRequest {
    return {
      ...this.#input,
      ...this.#random.pick<Partial<EvaluationRequest>>([
        { inputBytes: 0 },
        { inputBytes: MOST_BYTES + 1 },
        { reservedInputTokens: 0 },
        { evaluationId: "" },
        { requestDigest: "other" },
        { disclosureDecisionDigest: "other" },
      ]),
    };
  }

  #policy(): TypeSafeUsageAuthority {
    const policy = this.#policies.get(this.#input.purpose);
    if (policy === undefined) throw new Error("Each purpose has a policy");
    return policy;
  }

  #ask<Answer extends Outcome>(
    what: string,
    rule: (before: Entries) => Ruling,
    act: (sql: SqlStorage) => Answer,
  ): Promise<Answer | undefined> {
    return send(
      this.#world,
      this.#bakery,
      `${what} of ${this.#input.evaluationId}`,
      (_, before) => rule(before),
      async ({ storage }) => storage.transactionSync(() => act(storage.sql)),
    );
  }

  #reserve(input: EvaluationRequest) {
    const policy = this.#policy();
    const isBroken =
      input.evaluationId === "" ||
      input.inputBytes < 1 ||
      input.inputBytes > MOST_BYTES ||
      input.reservedInputTokens < 1 ||
      input.requestDigest === "other" ||
      input.disclosureDecisionDigest === "other";
    return this.#ask(
      "a reservation",
      (before) =>
        isBroken
          ? { refusals: { store_invalid: true } }
          : reserveRuling(input, policy, before),
      (sql) => reserveTypeSafeEvaluation(sql, input, policy),
    );
  }

  #replay(requestDigest: string) {
    const policy = this.#policy();
    const key = {
      ...this.#input,
      requestDigest,
      now: this.#world.simulation.nowMs(),
    };
    return this.#ask(
      "a replay",
      (before) => replayRuling(key, policy, before),
      (sql) => replayTypeSafeEvaluation(sql, key, policy, key.now),
    );
  }

  async #replayDamaged(): Promise<void> {
    const key = this.#input;
    const row = this.#row();
    if (row === undefined) return;
    await readDamaged(
      this.#world,
      this.#bakery,
      {
        what: `a replay of ${key.evaluationId}`,
        code: "typesafe_receipt_corrupt",
        table: EVALUATIONS,
        key: "evaluation_id",
        id: key.evaluationId,
        values:
          row.settlement_state === "pending"
            ? { state: "evaluated" }
            : this.#random.pick<Damage>([
                { state: "reserved" },
                { state: "evaluated", failure_code: "jev_unavailable" },
                { state: "failed", failure_code: null },
                { failure_code: "other" },
              ]),
      },
      (sql) =>
        replayTypeSafeEvaluation(
          sql,
          key,
          this.#policy(),
          this.#world.simulation.nowMs(),
        ),
    );
  }

  #settle(
    result: EvaluationResult,
    requestDigest: string = this.#input.requestDigest,
  ) {
    const policy = this.#policy();
    const key = {
      ...this.#input,
      requestDigest,
      now: this.#world.simulation.nowMs(),
    };
    return this.#ask(
      "a settlement",
      (before) => settleRuling(key, policy, result, before),
      (sql) => settleTypeSafeEvaluation(sql, key, policy, result, key.now),
    );
  }

  #release(requestDigest: string) {
    const key = { ...this.#input, requestDigest };
    return this.#ask(
      "a release",
      (before) => releaseRuling(key, before),
      (sql) => {
        releaseTypeSafeEvaluation(sql, key);
        return { ok: true as const };
      },
    );
  }
}

async function changePolicies(
  world: BudgetsWorld,
  bakery: Bakery,
  policies: Policies,
  actor: SimulatedActor,
): Promise<void> {
  const { random } = actor;
  const { organisationId } = bakery;
  const { simulation } = world;
  const write = (
    what: string,
    rule: (before: Entries) => Ruling,
    act: (sql: SqlStorage) => void,
  ) =>
    send(
      world,
      bakery,
      what,
      (_, before) => rule(before),
      async ({ storage }) => {
        act(storage.sql);
        return { ok: true as const };
      },
    );
  let connection = 0;
  while (await untilRush(world, actor, 10 * HOUR)) {
    const purpose = random.pick(PURPOSES);
    await send(
      world,
      bakery,
      "the usage of the day",
      (_, before) => ({
        refusals: {},
        isAnswer: (value) =>
          Object.entries(usageOn(before, purpose, simulation.nowMs())).every(
            ([field, amount]) => (value as Row)[field] === amount,
          ),
      }),
      async ({ storage }) => ({
        ok: true as const,
        value: readDailyTypeSafeUsage(
          storage.sql,
          organisationId,
          purpose,
          simulation.nowMs(),
        ),
      }),
    );
    if (random.chance(0.3)) {
      connection += 1;
      const row = {
        organisation_id: organisationId,
        revision: connection,
        probe_at: 0,
        updated_by: "person_owner",
        ...(random.chance(0.6)
          ? {
              provider: "typesafe",
              vault_handle: `vault:${organisationId}:typesafe:x`,
              tested_at: simulation.nowMs(),
            }
          : { provider: null, vault_handle: null, tested_at: null }),
      };
      await write(
        `connection ${connection}`,
        () => ({
          refusals: {},
          changes: change([
            entryKey("typesafe_connection", organisationId),
            row,
          ]),
        }),
        (sql) => {
          sql.exec(
            `INSERT INTO typesafe_connection
             (organisation_id, revision, updated_by, provider, vault_handle, tested_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (organisation_id) DO UPDATE SET
               revision = excluded.revision, provider = excluded.provider,
               vault_handle = excluded.vault_handle, tested_at = excluded.tested_at`,
            row.organisation_id,
            row.revision,
            row.updated_by,
            row.provider,
            row.vault_handle,
            row.tested_at,
          );
        },
      );
      if (random.chance(0.3)) continue;
      const policy = policies.get(purpose);
      if (policy?.kind === "active" && random.chance(0.5)) {
        const funding = fundingFrom(currentFunding(bakery.judge.entries));
        policies.set(purpose, { ...policy, funding });
        continue;
      }
    }
    const revision = (policies.get(purpose)?.revision ?? 0) + 1;
    policies.set(purpose, policyFrom(random, bakery, revision));
    if (random.chance(0.7))
      await write(
        `policy ${revision}`,
        (before) => invalidateRuling(purpose, revision - 1, before),
        (sql) =>
          invalidateTypeSafeEvaluations(
            sql,
            organisationId,
            purpose,
            revision - 1,
          ),
      );
  }
}
