import { isRecord, sha256HexSync } from "@kiji-kinetics/std";
import type {
  SeededRandom,
  SimulatedActor,
} from "@kiji-kinetics/std/simulation";

import { DAY, HOUR, MINUTE } from "../support";
import type { Entries, Outcome, Ruling } from "./judge";
import type { BudgetsWorld, Ledger, LedgerInstance } from "./world";

type Fields = Readonly<Record<string, unknown>>;
type Values = (input: Fields, random: SeededRandom) => unknown;

const SHA256 = /^[a-f0-9]{64}$/u;
const RUN_OUTCOMES = ["succeeded", "failed", "cancelled"];
const EXECUTION_OUTCOMES = [
  "succeeded",
  "platform_failed",
  "organisation_failed",
];
const WORDS: readonly (readonly string[])[] = [
  ["admission_compensated", "turn_cancelled"],
  ["open_admission", "freeze_admission"],
  ["model_receipt_missing", "provider_effect_indeterminate"],
];
const EXACT = new Set(["budget", "profile"]);
const WRONG_IDS: Readonly<Record<string, string>> = {
  executionId: "other",
  allocationId: "other",
  receiptDigest: "other",
  evidenceDigest: "other",
};

const BROKEN: Readonly<Record<string, Values>> = {
  executionDeadlineAt: ({ now }, random) =>
    random.pick([Number(now), Number(now) + 30_001, 0.5]),
  leaseExpiresAt: ({ executionDeadlineAt }, random) =>
    Number(executionDeadlineAt) + random.pick([0, 4_999, 5_001]),
  reservedCostMicros: (_, random) => random.pick([0, -1, 0.5]),
  runtimeGeneration: (_, random) => random.pick([0, 0.5]),
  turnLeaseGeneration: (_, random) => random.pick([0, 0.5]),
  next: ({ previous, next }, random) =>
    random.pick([
      { ...(next as object), leaseId: (previous as Fields).leaseId },
      {
        ...(next as object),
        runtimeGeneration: (previous as Fields).runtimeGeneration,
      },
      { ...(next as object), leaseId: "" },
    ]),
};

const ALTERED: Readonly<Record<string, Values>> = {
  outcome: ({ outcome, receiptId }, random) =>
    random.pick(
      (receiptId === undefined ? RUN_OUTCOMES : EXECUTION_OUTCOMES).filter(
        (other) => other !== outcome,
      ),
    ),
  placement: ({ placement }) => ({
    ...(placement as object),
    adapterRevision: "adapter-2",
  }),
  organisationId: () => "bakery_9",
  previous: ({ previous }) => ({
    ...(previous as object),
    leaseId: "lease_other",
  }),
  executionId: () => "cmx-other",
  allocationId: () => "wxa-other",
};

export const digest = (text: string): string => sha256HexSync(text);

export function broken<Input extends object>(
  random: SeededRandom,
  input: Input,
  skipped: readonly string[] = [],
): Readonly<{ field: string; input: Input }> {
  const fields = input as Fields;
  const field = pickField(random, fields, skipped);
  return {
    field,
    input: { ...input, [field]: brokenValue(random, field, fields) },
  };
}

export function altered<Input extends object>(
  random: SeededRandom,
  input: Input,
  skipped: readonly string[] = [],
): Readonly<{ field: string; input: Input }> {
  const fields = input as Fields;
  const field = pickField(random, fields, [
    "leaseExpiresAt",
    "kind",
    ...EXACT,
    ...skipped,
  ]);
  const earlier = (name: string) => ({ [name]: Number(fields[name]) - 1 });
  return {
    field,
    input: {
      ...input,
      ...(field === "executionDeadlineAt"
        ? { ...earlier("executionDeadlineAt"), ...earlier("leaseExpiresAt") }
        : { [field]: alteredValue(random, field, fields) }),
    },
  };
}

function pickField(
  random: SeededRandom,
  fields: Fields,
  skipped: readonly string[],
): string {
  return random.pick(
    Object.keys(fields).filter(
      (field) => fields[field] !== undefined && !skipped.includes(field),
    ),
  );
}

function brokenValue(
  random: SeededRandom,
  field: string,
  fields: Fields,
): unknown {
  const value = fields[field];
  const special = BROKEN[field];
  if (special !== undefined) return special(fields, random);
  if (!isRecord(value))
    return typeof value === "number"
      ? random.pick([-1, 0.5])
      : (WRONG_IDS[field] ?? "");
  const inner = pickField(random, value, []);
  const before = value[inner];
  return {
    ...value,
    [inner]:
      EXACT.has(field) && typeof before === "number"
        ? before + random.pick([1, -1])
        : brokenValue(random, inner, value),
  };
}

function alteredValue(
  random: SeededRandom,
  field: string,
  fields: Fields,
): unknown {
  const value = fields[field];
  const special = ALTERED[field];
  const words = WORDS.find((set) => set.includes(String(value)));
  if (special !== undefined) return special(fields, random);
  if (words !== undefined)
    return random.pick(words.filter((word) => word !== value));
  if (typeof value === "number") return value + 1;
  if (isRecord(value)) return altered(random, value).input;
  return SHA256.test(String(value))
    ? digest("other")
    : `other_${String(value)}`;
}

export function send<
  Instance extends LedgerInstance,
  Rules,
  Reply extends Outcome,
>(
  { simulation }: BudgetsWorld,
  ledger: Ledger<Instance, Rules>,
  what: string,
  rule: (rules: Rules, before: Entries) => Ruling,
  act: (instance: Instance) => Promise<Reply>,
): Promise<Reply | undefined> {
  return simulation
    .request(ledger.name, () =>
      ledger.object.call((instance) =>
        ledger.judge.judge(
          what,
          (before) => rule(ledger.rules, before),
          () => act(instance),
        ),
      ),
    )
    .catch(() => undefined);
}

export type Damage = Readonly<Record<string, string | number | null>>;

const DEADLINE = /(?<="deadlineAt":)\d+/u;
const TYPE_CHANGE = new Map<string, unknown>([
  ["number", -1],
  ["string", ""],
]);

function damagedValue(random: SeededRandom, value: unknown): unknown {
  if (!isRecord(value)) return TYPE_CHANGE.get(typeof value) ?? {};
  const field = random.pick(Object.keys(value));
  const { [field]: inner, ...rest } = value;
  return random.pick([
    { ...value, future: true },
    rest,
    { ...value, [field]: damagedValue(random, inner) },
  ]);
}

export function damagedJson(random: SeededRandom, stored: unknown): string {
  const text = String(stored);
  if (DEADLINE.test(text) && random.chance(0.3))
    return text.replace(DEADLINE, (atMs) => String(Number(atMs) + 1));
  return random.chance(0.2)
    ? "[]"
    : JSON.stringify(damagedValue(random, JSON.parse(text)));
}

export function readDamaged<
  Instance extends LedgerInstance & Readonly<{ storage: DurableObjectStorage }>,
  Rules,
>(
  world: BudgetsWorld,
  ledger: Ledger<Instance, Rules>,
  damage: Readonly<{
    what: string;
    code: string;
    table: string;
    key: string;
    id: string | number;
    values: Damage;
  }>,
  read: (sql: SqlStorage) => Outcome,
): Promise<Outcome | undefined> {
  const { table, key, id, values } = damage;
  const columns = Object.keys(values);
  const assignments = columns.map((column) => `${column} = ?`).join(", ");
  return send(
    world,
    ledger,
    `${damage.what} with a damaged ${columns.join(" and ")}`,
    () => ({ refusals: { [damage.code]: true } }),
    async ({ storage: { sql } }) => {
      const write = (row: Readonly<Record<string, SqlStorageValue>>) =>
        sql.exec(
          `UPDATE ${table} SET ${assignments} WHERE ${key} = ?`,
          ...columns.map((column) => row[column]),
          id,
        );
      const original = sql
        .exec<Record<string, SqlStorageValue>>(
          `SELECT ${columns.join(", ")} FROM ${table} WHERE ${key} = ?`,
          id,
        )
        .toArray()[0];
      if (original === undefined) throw new Error("The damaged row is lost");
      write(values);
      try {
        return read(sql);
      } catch (error) {
        return {
          ok: false as const,
          error: { code: error instanceof Error ? error.message : "" },
        };
      } finally {
        write(original);
      }
    },
  );
}

export async function untilRush(
  { simulation, startAtMs, days }: BudgetsWorld,
  { name, random }: SimulatedActor,
  longestMs: number,
): Promise<boolean> {
  const now = simulation.nowMs();
  const atMs = now + random.between(MINUTE, longestMs);
  const unit = random.pick([MINUTE, 4 * HOUR]);
  const rush = random.chance(0.1)
    ? Math.ceil(atMs / DAY) * DAY + random.pick([-1, 0])
    : Math.ceil(atMs / unit) * unit;
  await simulation.sleep(rush - now, name);
  return rush < startAtMs + days * DAY;
}
