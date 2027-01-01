import { CAPABILITY_CATALOGUE } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { READ_AND_PROPOSE_ORGANISATION_GRANTS } from "@kiji-kinetics/authority/data/capability-policy";
import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  invariantsOf,
  type HoldInvariant,
} from "@kiji-kinetics/std/simulation";

import type { Caller } from "../callers";
import { SnapshotHistory, isLostCall } from "../support";
import {
  snapshotReader,
  type Policy,
  type Session,
  type ShopRows,
  type Snapshot,
} from "./model";
import {
  KEY_VALUE_LATE_MS,
  resolveScope,
  type AccessWorld,
  type Shop,
} from "./world";

const INVARIANTS = {
  right_is_held:
    "nobody acts without a right that they held at some moment of the call",
  holder_is_not_refused:
    "a person who holds the right for the whole call is not refused",
  one_organisation:
    "a decision, a list and a change stay in the Organisation that they name",
  forged_right_is_refused:
    "a changed authority or a changed partition gives no right",
  true_answer: "a change that is answered as done is done, and no other is",
  answered_change_stays:
    "a permission change that was answered is never undone by an older policy",
  policy_is_the_rows:
    "a policy snapshot holds the modes that the permission rows had",
  head_goes_on:
    "the Organisation never goes back to an older policy, and its policy is a stored one",
  revision_for_a_change:
    "each change raises the revision by one and writes one receipt and one audit event",
  grant_ends_once:
    "a grant starts at revision one, is revoked one time and never changes",
  defaults_keep_changes:
    "the access defaults change no row and bring back no revoked grant",
  one_grant_for_a_change: "two equal presses make one grant",
  label_names_the_readers:
    "a source label names the current holders of its grants and nobody else",
  an_owner_stays: "an Organisation always has an owner",
  no_unexpected_error: "no command fails without a fault",
  copy_is_current:
    "a publication copies only a policy that was still the newest after its activation",
  policy_settles:
    "after the faults the newest policy, its copy and the Organisation agree with the permission rows",
} as const;

export const hold: HoldInvariant<keyof typeof INVARIANTS> =
  invariantsOf(INVARIANTS);

export type Worker = Caller &
  Readonly<{ world: AccessWorld; shop: Shop; ledger: AccessLedger }>;

export type Watch = Readonly<{
  sinceMs: number;
  start: ShopRows;
  rows: () => readonly ShopRows[];
  ever: (holds: (rows: ShopRows) => boolean) => boolean;
  always: (holds: (rows: ShopRows) => boolean) => boolean;
  sessions: (sessionId: string) => readonly (Session | undefined)[];
  isDisturbed: () => boolean;
  isCopyLate: () => boolean;
}>;

export function watch({ world, shop, ledger, name }: Worker): Watch {
  const { simulation } = world;
  const { tick, injected } = simulation;
  const sinceMs = simulation.nowMs();
  const first = injected.length;
  const channels = [
    `worker ${name}:`,
    `object ${shop.name}:`,
    `object of ${shop.name}:`,
    `key value store ${shop.name}:`,
  ];
  const rows = () =>
    ledger.history.since(tick).map((snapshot) => rowsOf(snapshot, shop));
  const ever: Watch["ever"] = (holds) => rows().some(holds);
  return {
    sinceMs,
    start: ledger.now(shop),
    rows,
    ever,
    always: (holds) => rows().every(holds),
    sessions: (sessionId) =>
      ledger.history.since(tick).map(({ sessions }) => sessions.get(sessionId)),
    isDisturbed: () =>
      injected
        .slice(first)
        .some((id) => channels.some((channel) => id.startsWith(channel))),
    isCopyLate: () =>
      ever(
        ({ copyWrittenAtMs }) => copyWrittenAtMs > sinceMs - KEY_VALUE_LATE_MS,
      ),
  };
}

type Failure<Code extends string> = Code | Readonly<{ code: Code }>;

export function answer<Value, Code extends string>(
  { world, name }: Worker,
  what: string,
  result:
    | Readonly<{ ok: true; value: Value }>
    | Readonly<{ ok: false; error: Failure<Code> }>,
  reasons: Readonly<Partial<Record<NoInfer<Code>, () => boolean>>>,
): Value | undefined {
  world.simulation.record(
    `${name}: ${what} ${result.ok ? "done" : JSON.stringify(result.error)}`,
  );
  if (result.ok) return result.value;
  const code =
    typeof result.error === "string" ? result.error : result.error.code;
  hold(
    reasons[code]?.() === true,
    "holder_is_not_refused",
    () => `${name}: ${what} was refused with ${JSON.stringify(result.error)}`,
  );
  return undefined;
}

export async function scopeFor(
  worker: Worker,
  db: SingleDatabase,
): Promise<OrganisationExecutionScope | null> {
  const resolving = watch(worker);
  const resolved = await resolveScope(db, worker.shop.organisationId);
  return (
    answer(worker, "find the placement", resolved, {
      organisation_placement_missing: () =>
        resolving.ever(({ fence }) => fence === null),
    }) ?? null
  );
}

const EXPECTED_WARNINGS = [
  "access.change_failed",
  "policy.load_failed_default_deny",
  "policy.load_exception_default_deny",
  "policy.kv_snapshot_invalid",
  "policy.capability_rows_not_published",
  "policy.capability_rows_not_read",
];

export class AccessLedger {
  readonly history: SnapshotHistory<Snapshot>;
  readonly unexpected: string[] = [];
  readonly outcomes = new Map<string, number>();
  readonly #world: AccessWorld;
  readonly #policies = new Map<string, Policy>();
  readonly #modes = new Map<string, string[]>();
  readonly #answered = new Map<string, Map<string, number>>();
  readonly #heads: readonly (readonly [Shop, SnapshotHistory<Head>])[];
  readonly #remembered = new Map<string, ShopRows["rules"]>();

  constructor(world: AccessWorld) {
    this.#world = world;
    this.history = new SnapshotHistory(
      world.simulation,
      world.database,
      snapshotReader(world.database),
    );
    this.#heads = world.shops.map((shop) => [
      shop,
      new SnapshotHistory(world.simulation, shop.object, headReader(shop)),
    ]);
    for (const shop of world.shops) this.#remember(shop, this.now(shop));
  }

  report(warning: string): void {
    if (!EXPECTED_WARNINGS.some((name) => warning.includes(name)))
      this.unexpected.push(warning);
  }

  count(outcome: string): void {
    this.outcomes.set(outcome, (this.outcomes.get(outcome) ?? 0) + 1);
  }

  now(shop: Shop): ShopRows {
    return rowsOf(this.history.now, shop);
  }

  people(shop: Shop): readonly string[] {
    return this.#world.database
      .prepare(
        "SELECT person_id FROM person WHERE organisation_id = ? ORDER BY display_name, person_id",
      )
      .all(shop.organisationId)
      .map(({ person_id }) => String(person_id));
  }

  objectFence({ object }: Shop): string {
    const row = object
      .prepare("SELECT fence_token FROM state_object_activation")
      .get();
    return String(row?.fence_token);
  }

  breaks(rule: keyof typeof INVARIANTS, detail: string): void {
    try {
      hold(false, rule, () => detail);
    } catch (error) {
      this.#world.simulation.fail(error);
    }
  }

  broken({ world: { simulation }, name }: Worker, error: unknown): void {
    if (!isLostCall(error)) simulation.fail(error);
    simulation.record(`${name}: stopped with ${String(error)}`);
  }

  policy(shop: Shop, version: number): Policy | null {
    return this.#policies.get(`${shop.name} ${version}`) ?? null;
  }

  isAnswered(shop: Shop, rules: ShopRows["rules"]): void {
    const answered = this.#answered.get(shop.name) ?? new Map<string, number>();
    for (const [capabilityId, { revision }] of rules)
      answered.set(
        capabilityId,
        Math.max(revision, answered.get(capabilityId) ?? 0),
      );
    this.#answered.set(shop.name, answered);
    this.#keepsAnswers(shop, this.now(shop));
  }

  afterStep(): void {
    const [unexpected] = this.unexpected;
    hold(unexpected === undefined, "no_unexpected_error", () => unexpected);
    for (const [shop, head] of this.#heads) this.#headGoesOn(shop, head);
    const change = this.history.takeChange();
    if (change === undefined) return;
    for (const shop of this.#world.shops) {
      const before = rowsOf(change.before, shop);
      const now = rowsOf(change.now, shop);
      this.#remember(shop, now);
      this.#revisions(shop, before, now);
      hold(
        now.receipts === before.receipts ||
          isWrittenBy(now.lastReceipt, shop, now),
        "one_organisation",
        () => ({ shop: shop.name, receipt: now.lastReceipt, fence: now.fence }),
      );
      hold(
        now.approvers.join() === before.approvers.join() ||
          now.approverAudits.length > before.approverAudits.length,
        "one_organisation",
        () => `${shop.name} has other approvers without an audit`,
      );
      if (before.grants !== now.grants) this.#grants(shop, before, now);
      if (before.rules !== now.rules) this.#rules(shop, before, now);
      if (before.policy !== now.policy) {
        this.#policyIsTheRows(shop, before, now);
        this.#keepsAnswers(shop, now);
      }
      hold(
        now.members.some(({ role, isActive }) => isActive && role === "owner"),
        "an_owner_stays",
        () => shop.name,
      );
    }
  }

  #remember(shop: Shop, { policy, rules }: ShopRows): void {
    if (
      this.#remembered.get(shop.name) === rules &&
      policy === this.policy(shop, policy?.version ?? 0)
    )
      return;
    this.#remembered.set(shop.name, rules);
    if (policy !== null)
      this.#policies.set(`${shop.name} ${policy.version}`, policy);
    for (const [capabilityId, { mode, revision }] of rules) {
      const key = `${shop.name} ${capabilityId}`;
      const modes = this.#modes.get(key) ?? [];
      modes[revision] = mode;
      this.#modes.set(key, modes);
    }
  }

  #headGoesOn(shop: Shop, head: SnapshotHistory<Head>): void {
    const change = head.takeChange();
    if (change === undefined || change.now.version === 0) return;
    const { before, now } = change;
    hold(
      now.version >= before.version &&
        this.policy(shop, now.version)?.body === now.body,
      "head_goes_on",
      () => ({ shop: shop.name, version: now.version, before: before.version }),
    );
  }

  #revisions(shop: Shop, before: ShopRows, now: ShopRows): void {
    const raised = now.projectionRevision - before.projectionRevision;
    const receipts = now.receipts - before.receipts;
    const isSame =
      before.grants === now.grants &&
      before.rules === now.rules &&
      JSON.stringify(before.members) === JSON.stringify(now.members);
    hold(
      raised >= 0 &&
        raised <= 1 &&
        now.configurationVersion - before.configurationVersion === raised &&
        now.audits - before.audits === receipts &&
        (raised === receipts ||
          (raised === 1
            ? isSame && now.budgetRevision > before.budgetRevision
            : isSame && receipts === 1)),
      "revision_for_a_change",
      () => ({ shop: shop.name, before: summary(before), now: summary(now) }),
    );
  }

  #grants(shop: Shop, before: ShopRows, now: ShopRows): void {
    const earlier = new Map(
      before.grants.map((grant) => [grant.grantId, grant]),
    );
    const isRaised = now.projectionRevision > before.projectionRevision;
    for (const grant of now.grants) {
      const known = earlier.get(grant.grantId);
      if (known === grant || known?.revision === grant.revision) continue;
      hold(
        known === undefined
          ? grant.isActive && grant.revision === 1
          : known.isActive &&
              !grant.isActive &&
              grant.revision === known.revision + 1 &&
              grant.fixed === known.fixed,
        "grant_ends_once",
        () => ({ shop: shop.name, known, grant }),
      );
      hold(
        (grant.receipt.startsWith("console") &&
          (grant.source !== "baseline" ||
            grant.receipt === `console_${now.fence}`)) ||
          (known !== undefined && grant.receipt === known.receipt) ||
          (isRaised && isWrittenBy(grant.receipt, shop, now)),
        "revision_for_a_change",
        () => ({ shop: shop.name, grant }),
      );
      hold(
        known === undefined ||
          grant.source !== "baseline" ||
          known.receipt === grant.receipt,
        "defaults_keep_changes",
        () => ({ shop: shop.name, known, grant }),
      );
    }
    hold(
      now.grants.length >= before.grants.length,
      "grant_ends_once",
      () => `${shop.name} lost a grant`,
    );
    const keys = now.grants
      .filter(
        ({ isActive, source, receipt }) =>
          isActive && source === "operator" && !receipt.startsWith("console"),
      )
      .map(({ key }) => key);
    hold(new Set(keys).size === keys.length, "one_grant_for_a_change", () => ({
      shop: shop.name,
      keys,
    }));
  }

  #rules(shop: Shop, before: ShopRows, now: ShopRows): void {
    const isRaised = now.projectionRevision > before.projectionRevision;
    for (const [capabilityId, rule] of now.rules) {
      const known = before.rules.get(capabilityId);
      if (known?.revision === rule.revision) continue;
      const detail = () => ({ shop: shop.name, capabilityId, known, rule });
      hold(
        rule.revision === (known?.revision ?? 0) + 1,
        "revision_for_a_change",
        detail,
      );
      hold(
        rule.receipt === `console_${now.fence}` ||
          (isRaised && isWrittenBy(rule.receipt, shop, now)),
        "revision_for_a_change",
        detail,
      );
      hold(
        (rule.source === "baseline") === (known === undefined),
        "defaults_keep_changes",
        detail,
      );
    }
    hold(
      now.rules.size >= before.rules.size,
      "defaults_keep_changes",
      () => `${shop.name} lost a permission row`,
    );
  }

  #policyIsTheRows(shop: Shop, before: ShopRows, now: ShopRows): void {
    const { policy } = now;
    hold(
      policy !== null && policy.version === (before.policy?.version ?? 0) + 1,
      "policy_is_the_rows",
      () => ({ shop: shop.name, version: policy?.version }),
    );
    for (const [capabilityId, mode] of policy.modes)
      hold(
        this.#modes.get(`${shop.name} ${capabilityId}`)?.includes(mode) ===
          true,
        "policy_is_the_rows",
        () => ({ shop: shop.name, capabilityId, mode }),
      );
    hold(
      policy.credentials.every((credential) => credential.endsWith(shop.name)),
      "one_organisation",
      () => ({ shop: shop.name, credentials: policy.credentials }),
    );
  }

  #keepsAnswers(shop: Shop, { policy }: ShopRows): void {
    for (const [capabilityId, revision] of this.#answered.get(shop.name) ?? [])
      hold(
        (this.#modes.get(`${shop.name} ${capabilityId}`) ?? [])
          .slice(revision)
          .includes(policy?.modes.get(capabilityId) ?? "absent"),
        "answered_change_stays",
        () => ({
          shop: shop.name,
          capabilityId,
          revision,
          mode: policy?.modes.get(capabilityId),
          version: policy?.version,
        }),
      );
  }

  hasDefaults({ rules, grants }: ShopRows): boolean {
    return (
      READ_AND_PROPOSE_ORGANISATION_GRANTS.every(({ capabilityId }) => {
        const rule = rules.get(capabilityId);
        return rule?.source !== "baseline" || rule.mode === "enabled";
      }) &&
      CAPABILITY_CATALOGUE.every(({ capabilityId }) =>
        rules.has(capabilityId),
      ) &&
      READ_AND_PROPOSE_ORGANISATION_GRANTS.every(({ grantId }) =>
        grants.some((grant) => grant.grantId === grantId),
      )
    );
  }

  converged(): void {
    for (const [shop, { now: head }] of this.#heads) {
      const { policy, rules, copy } = this.now(shop);
      hold(
        policy !== null &&
          policy.modes.size === rules.size &&
          [...rules].every(([id, { mode }]) => policy.modes.get(id) === mode) &&
          copy === policy.body &&
          head.body === policy.body,
        "policy_settles",
        () => ({
          shop: shop.name,
          version: policy?.version,
          isCopied: copy === policy?.body,
          isActivated: head.body === policy?.body,
          changed: [...rules].filter(
            ([id, { mode }]) => policy?.modes.get(id) !== mode,
          ),
        }),
      );
    }
  }
}

type Head = Readonly<{ version: number; body: string }>;

function headReader({ object }: Shop): () => Head {
  const statement = object.prepare(
    "SELECT active_version AS version, body FROM organisation_policy_head",
  );
  return () => {
    const row = statement.get();
    return { version: Number(row?.version ?? 0), body: String(row?.body) };
  };
}

const isWrittenBy = (receipt: string, shop: Shop, { fence }: ShopRows) =>
  receipt.includes(shop.name) &&
  (receipt.endsWith("_no_fence") || receipt.endsWith(`_${fence}`));

function rowsOf(snapshot: Snapshot, shop: Shop): ShopRows {
  const rows = snapshot.shops.get(shop.organisationId);
  if (rows === undefined) throw new Error(`No rows of ${shop.organisationId}`);
  return rows;
}

function summary(rows: ShopRows) {
  const { configurationVersion, projectionRevision, receipts, audits } = rows;
  return { configurationVersion, projectionRevision, receipts, audits };
}
