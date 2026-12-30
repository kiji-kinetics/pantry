import type { CustomerScenarioDocument } from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import { parseCustomerScenarioDocument } from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import {
  parseFloorLayoutDocument,
  type FloorLayoutDocument,
} from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  deleteCustomerScenario,
  readCustomerScenario,
  restoreCustomerScenarioRevision,
  saveCustomerScenario,
} from "../scenarios/customer-scenarios";
import {
  deleteFloorLayout,
  readFloorLayout,
  saveFloorLayout,
} from "../scenarios/floor-layouts";

/**
 * The floor layouts and the scenarios of the kitchen simulator (Plan 107
 * phase 2, KIT-02), as operations (FND-12). The Simulator and the agent save,
 * delete and restore them through the same store functions. A scenario is a
 * trial plan of a shift: no stock, order or device changes with it.
 */

const RECORD = "^[a-z0-9][a-z0-9-]{0,127}$";

/** The document of the Simulator: its store checks each field. */
type RecordDocument = Readonly<Record<string, unknown>>;
const DOCUMENT = Type.Unsafe<RecordDocument>({ type: "object" });

/**
 * The revision that a page read, and 0 for a record that is new. Null: the
 * record of now, for the agent.
 */
const EXPECTED = orNull(Type.Integer({ minimum: 0 }));
/** The revision of a record that exists. Null: the record of now. */
const EXPECTED_EXISTING = orNull(Type.Integer({ minimum: 1 }));

/** What the store takes: null for a record that does not exist yet. */
function storeRevision(
  given: number | null,
  current: number | null,
): number | null {
  if (given === null) return current;
  return given === 0 ? null : given;
}

/** True: another person changed the record after the page read it. */
function differs(given: number | null, current: number | null): boolean {
  if (given === null) return false;
  return given === 0 ? current !== null : given !== current;
}

/** The sentence of the store, which names what the caller corrects. */
function because<Code extends string>(
  error: Readonly<{ code: Code; message: string }>,
): OperationRefused<Code> {
  return refused(error.code, { message: error.message });
}

const READ_LAYOUT = "Call kitchen_floor_layout_read before you try again.";
const READ_SCENARIO = "Call kitchen_scenario_read before you try again.";
const DETAIL =
  "The detail names what is wrong. Correct it and call the tool again.";

const LAYOUT_MISSING: OperationRefusal = {
  status: 404,
  words: {
    en: "This floor layout does not exist. Nothing changed.",
    ja: "この間取りはありません。変更していません。",
  },
  agent: "Use a layoutId from kitchen_floor_layout_read.",
};

const LAYOUT_STALE: OperationRefusal = {
  status: 409,
  words: {
    en: "Another person changed this floor layout. Look at it again. Nothing changed.",
    ja: "ほかの人がこの間取りを変更しました。もう一度確認してください。変更していません。",
  },
  agent: READ_LAYOUT,
};

const SCENARIO_MISSING: OperationRefusal = {
  status: 404,
  words: {
    en: "This scenario does not exist. Nothing changed.",
    ja: "このシナリオはありません。変更していません。",
  },
  agent: "Use a scenarioId from kitchen_scenarios_read.",
};

const SCENARIO_STALE: OperationRefusal = {
  status: 409,
  words: {
    en: "Another person changed this scenario. Look at it again. Nothing changed.",
    ja: "ほかの人がこのシナリオを変更しました。もう一度確認してください。変更していません。",
  },
  agent: READ_SCENARIO,
};

const SCENARIO_INVALID: OperationRefusal = {
  status: 422,
  words: {
    en: "This scenario is not valid. Nothing changed.",
    ja: "このシナリオは正しくありません。変更していません。",
  },
  agent: DETAIL,
};

const LABELS = {
  layout: { en: "Floor layout", ja: "間取り" },
  room: { en: "Room", ja: "部屋" },
  equipment: { en: "Equipment", ja: "設備" },
  scenario: { en: "Scenario", ja: "シナリオ" },
  staff: { en: "Staff", ja: "スタッフ" },
  products: { en: "Products", ja: "商品" },
  version: { en: "Version", ja: "バージョン" },
} as const satisfies Readonly<Record<string, Words>>;

// A title is text of a person, so it is the value of a line.
function titleFact(
  label: Words,
  before: string | null,
  after: string | null,
): OperationFact {
  return { label, before, after, written: true };
}

function countFact(
  label: Words,
  before: number | null,
  after: number | null,
): OperationFact {
  const text = (count: number | null) => (count === null ? null : `${count}`);
  return { label, before: text(before), after: text(after) };
}

function roomText({ widthMeters, depthMeters }: FloorLayoutDocument): string {
  return `${String(widthMeters)} m × ${String(depthMeters)} m`;
}

type Stores = Pick<OperationCardContext<Env>, "env" | "scope">;

function layoutOf({ env, scope }: Stores, layoutId: string) {
  return readFloorLayout(env, scope.database, scope.organisationId, layoutId);
}

function scenarioOf({ env, scope }: Stores, scenarioId: string) {
  return readCustomerScenario(
    env,
    scope.database,
    scope.organisationId,
    scenarioId,
  );
}

/** The id that a document names, for the activity line of a refused save. */
function namedId(document: RecordDocument, field: string): string | null {
  const id = document[field];
  return typeof id === "string" && new RegExp(RECORD, "u").test(id) ? id : null;
}

type Saved<Summary> = Readonly<{ summary: Summary; changed: boolean }>;

/**
 * One save of a document through its store. The caller that gives no
 * revision saves on the record of now.
 */
async function savedDocument<
  Summary extends Readonly<{ currentRevision: number }>,
  Code extends string,
>(
  context: OperationContext<Env>,
  {
    document,
    expectedRevision,
  }: Readonly<{ document: RecordDocument; expectedRevision: number | null }>,
  idField: string,
  read: (
    stores: Stores,
    id: string,
  ) => Promise<Readonly<{ summary: Summary }> | null>,
  save: (
    env: Env,
    database: Stores["scope"]["database"],
    organisationId: Stores["scope"]["organisationId"],
    document: unknown,
    expectedRevision: number | null,
    actor: string,
    now: number,
  ) => Promise<
    | Readonly<{ ok: true; value: Saved<Summary> }>
    | Readonly<{ ok: false; error: Readonly<{ code: Code; message: string }> }>
  >,
): Promise<Saved<Summary> | OperationRefused<Code>> {
  const { env, scope, actor, now } = context;
  const id = namedId(document, idField);
  const current = id === null ? null : await read(context, id);
  const saved = await save(
    env,
    scope.database,
    scope.organisationId,
    document,
    storeRevision(expectedRevision, current?.summary.currentRevision ?? null),
    actor.member.userId,
    now,
  );
  return saved.ok ? saved.value : because(saved.error);
}

const SCOPE = {
  layouts: "kitchen-floor-layouts:shop",
  scenarios: "kitchen-scenarios:shop",
} as const;

type LayoutSaveRefusal = "floor_layout_invalid" | "floor_layout_stale";

const layoutSaveOutcome = Type.Object(
  {
    layoutId: Type.String({ pattern: RECORD }),
    revision: Type.Integer({ minimum: 1 }),
    /** False: the store had this layout already, and no revision is new. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenFloorLayoutSave = defineOperation({
  id: "kitchen_floor_layout.save",
  title: { en: "Save a floor layout", ja: "間取りを保存" },
  description:
    "Save one floor layout of the kitchen simulator, as a person does in the Simulator: a FloorLayoutDocument (floor_layout.v1) with the room, the walls, the doors and each piece of equipment with its ratedKw. " +
    "For a change, read the layout with kitchen_floor_layout_read, change its document and give the whole document back with the same layoutId. For a new layout, give a new layoutId. expectedRevision: null. " +
    "A scenario that uses the layout keeps the layout that it was saved with, until a person saves that scenario again. The real shop does not change.",
  input: Type.Object(
    { document: DOCUMENT, expectedRevision: EXPECTED },
    { additionalProperties: false },
  ),
  outcome: layoutSaveOutcome,
  refusals: {
    floor_layout_invalid: {
      status: 422,
      words: {
        en: "This floor layout is not valid. Nothing changed.",
        ja: "この間取りは正しくありません。変更していません。",
      },
      agent: DETAIL,
    },
    floor_layout_stale: LAYOUT_STALE,
  },
  subject: ({ document }, outcome) => ({
    type: "kitchen_floor_layout",
    id: outcome?.layoutId ?? namedId(document, "layoutId"),
  }),
  authority: {
    capability: CAPABILITY_KEYS.kitchenScenarioEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The title and the labels of the equipment are text that each member reads.
  content: {
    scope: SCOPE.layouts,
    reaches: "organisation",
    readers: "every_member",
  },
  // The answer cannot hold the document of before, so no step gives it back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_floor_layout_read",
  card: async (
    context: OperationCardContext<Env>,
    { document, expectedRevision },
  ): Promise<OperationCard<LayoutSaveRefusal>> => {
    const parsed = parseFloorLayoutDocument(document);
    if (!parsed.ok)
      return refused("floor_layout_invalid", { message: parsed.message });
    const next = parsed.value;
    const current = await layoutOf(context, next.layoutId);
    if (differs(expectedRevision, current?.summary.currentRevision ?? null))
      return refused("floor_layout_stale");
    const before = current?.document ?? null;
    return {
      kind: "card",
      facts: [
        titleFact(LABELS.layout, before?.title ?? null, next.title),
        {
          label: LABELS.room,
          before: before === null ? null : roomText(before),
          after: roomText(next),
        },
        countFact(
          LABELS.equipment,
          before?.equipment.length ?? null,
          next.equipment.length,
        ),
      ],
    };
  },
  say: {
    en: ({ changed, revision }) =>
      changed
        ? `The floor layout is saved as version ${String(revision)}.`
        : "The floor layout was saved already.",
    ja: ({ changed, revision }) =>
      changed
        ? `間取りをバージョン${String(revision)}として保存しました。`
        : "この間取りはすでに保存されています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Static<typeof layoutSaveOutcome>, LayoutSaveRefusal>
  > => {
    const saved = await savedDocument(
      context,
      input,
      "layoutId",
      layoutOf,
      saveFloorLayout,
    );
    if ("kind" in saved) return saved;
    const { summary, changed } = saved;
    return {
      kind: "done",
      outcome: {
        layoutId: summary.layoutId,
        revision: summary.currentRevision,
        changed,
      },
    };
  },
});

type LayoutDeleteRefusal =
  "floor_layout_not_found" | "floor_layout_stale" | "floor_layout_in_use";

const layoutDeleteInput = Type.Object(
  {
    layoutId: Type.String({ pattern: RECORD }),
    expectedRevision: EXPECTED_EXISTING,
  },
  { additionalProperties: false },
);

const layoutDeleteOutcome = Type.Object(
  {
    layoutId: Type.String({ pattern: RECORD }),
    /** False: the store had no layout with this id. */
    deleted: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenFloorLayoutDelete = defineOperation({
  id: "kitchen_floor_layout.delete",
  title: { en: "Delete a floor layout", ja: "間取りを削除" },
  description:
    "Delete one saved floor layout of the kitchen simulator, as a person does in the Simulator. Give a layoutId from kitchen_floor_layout_read. expectedRevision: null. " +
    "A layout that a saved scenario uses stays: the refusal names those scenarios. A robot check that used the layout keeps its recording.",
  input: layoutDeleteInput,
  outcome: layoutDeleteOutcome,
  refusals: {
    floor_layout_not_found: LAYOUT_MISSING,
    floor_layout_stale: LAYOUT_STALE,
    floor_layout_in_use: {
      status: 409,
      words: {
        en: "A saved scenario uses this floor layout, so it stays. Nothing changed.",
        ja: "保存したシナリオがこの間取りを使っているため、削除できません。変更していません。",
      },
      agent:
        "The detail names the scenarios. Tell the person. Do not call the tool again in this turn.",
    },
  },
  subject: ({ layoutId }) => ({ type: "kitchen_floor_layout", id: layoutId }),
  authority: {
    capability: CAPABILITY_KEYS.kitchenScenarioEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The input holds an id and a revision, and no text.
  content: { scope: SCOPE.layouts, reaches: "organisation", readers: "asker" },
  // No step gives a deleted layout back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_floor_layout_read",
  card: async (
    context: OperationCardContext<Env>,
    { layoutId, expectedRevision },
  ): Promise<OperationCard<LayoutDeleteRefusal>> => {
    const current = await layoutOf(context, layoutId);
    if (current === null) return refused("floor_layout_not_found");
    if (differs(expectedRevision, current.summary.currentRevision))
      return refused("floor_layout_stale");
    return {
      kind: "card",
      facts: [
        titleFact(LABELS.layout, current.document.title, null),
        { label: LABELS.room, before: roomText(current.document), after: null },
      ],
    };
  },
  say: {
    en: ({ deleted }) =>
      deleted
        ? "The floor layout is deleted."
        : "No floor layout has this id. Nothing was deleted.",
    ja: ({ deleted }) =>
      deleted
        ? "間取りを削除しました。"
        : "このIDの間取りはありません。何も削除していません。",
  },
  run: async (
    context: OperationContext<Env>,
    { layoutId, expectedRevision },
  ): Promise<
    OperationRun<Static<typeof layoutDeleteOutcome>, LayoutDeleteRefusal>
  > => {
    const { env, scope } = context;
    const current = await layoutOf(context, layoutId);
    // A second run of a delete finds no layout: the first run took it.
    if (current === null)
      return { kind: "done", outcome: { layoutId, deleted: false } };
    const deleted = await deleteFloorLayout(
      env,
      scope.database,
      scope.organisationId,
      layoutId,
      expectedRevision ?? current.summary.currentRevision,
    );
    if (!deleted.ok) return because(deleted.error);
    return { kind: "done", outcome: { layoutId, deleted: true } };
  },
});

type ScenarioSaveRefusal =
  | "customer_scenario_invalid"
  | "customer_scenario_stale"
  | "customer_scenario_not_found"
  | "floor_layout_not_found";

const SCENARIO_SAVE_REFUSALS: Readonly<
  Record<ScenarioSaveRefusal, OperationRefusal>
> = {
  customer_scenario_invalid: SCENARIO_INVALID,
  customer_scenario_stale: SCENARIO_STALE,
  customer_scenario_not_found: SCENARIO_MISSING,
  floor_layout_not_found: {
    ...LAYOUT_MISSING,
    words: {
      en: "The floor layout of this scenario does not exist. Nothing changed.",
      ja: "このシナリオの間取りがありません。変更していません。",
    },
  },
};

const scenarioSaveOutcome = Type.Object(
  {
    scenarioId: Type.String({ pattern: RECORD }),
    revision: Type.Integer({ minimum: 1 }),
    /** False: the store had this scenario already, and no version is new. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

const SCENARIO_AUTHORITY = {
  capability: CAPABILITY_KEYS.kitchenScenarioEdit,
  role: "admin",
  readRole: "viewer",
} as const;

/** The lines that a scenario shows on a card: its title and its size. */
function scenarioFacts(
  before: CustomerScenarioDocument | null,
  after: CustomerScenarioDocument | null,
): readonly OperationFact[] {
  return [
    titleFact(LABELS.scenario, before?.title ?? null, after?.title ?? null),
    countFact(
      LABELS.staff,
      before?.staff.length ?? null,
      after?.staff.length ?? null,
    ),
    countFact(
      LABELS.products,
      before?.workflows.length ?? null,
      after?.workflows.length ?? null,
    ),
  ];
}

export const kitchenScenarioSave = defineOperation({
  id: "kitchen_scenario.save",
  title: { en: "Save a scenario", ja: "シナリオを保存" },
  description:
    "Save one scenario of the kitchen simulator as a new version, as an owner or an admin does in the Simulator: a CustomerScenarioDocument (customer_scenario.v1) with its staff, its products with their steps, and its orders. " +
    "floorLayoutId names a saved floor layout, and floorLayoutDigest is the currentDigest of that layout from kitchen_floor_layout_read. For a change, give the whole document with the same scenarioId. expectedRevision: null. " +
    "The store checks that the shift can run, and a refusal names what is wrong. A scenario is a trial plan: the real shop does not change. kitchen_scenario_restore gives an older version back.",
  input: Type.Object(
    { document: DOCUMENT, expectedRevision: EXPECTED },
    { additionalProperties: false },
  ),
  outcome: scenarioSaveOutcome,
  refusals: SCENARIO_SAVE_REFUSALS,
  subject: ({ document }, outcome) => ({
    type: "kitchen_scenario",
    id: outcome?.scenarioId ?? namedId(document, "scenarioId"),
  }),
  authority: SCENARIO_AUTHORITY,
  // The title, the note and the names of staff and products are text that
  // each member reads.
  content: {
    scope: SCOPE.scenarios,
    reaches: "organisation",
    readers: "every_member",
  },
  // A first version has no version before it, so no one step takes each save
  // back. A person restores an older version.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_scenario_read",
  card: async (
    context: OperationCardContext<Env>,
    { document, expectedRevision },
  ): Promise<OperationCard<ScenarioSaveRefusal>> => {
    const parsed = parseCustomerScenarioDocument(document);
    if (!parsed.ok)
      return refused("customer_scenario_invalid", { message: parsed.message });
    const current = await scenarioOf(context, parsed.value.scenarioId);
    const revision = current?.summary.currentRevision ?? null;
    if (differs(expectedRevision, revision))
      return refused("customer_scenario_stale");
    return {
      kind: "card",
      facts: [
        ...scenarioFacts(current?.document ?? null, parsed.value),
        countFact(LABELS.version, revision, (revision ?? 0) + 1),
      ],
    };
  },
  say: {
    en: ({ changed, revision }) =>
      changed
        ? `The scenario is saved as version ${String(revision)}.`
        : "The scenario was saved already.",
    ja: ({ changed, revision }) =>
      changed
        ? `シナリオをバージョン${String(revision)}として保存しました。`
        : "このシナリオはすでに保存されています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Static<typeof scenarioSaveOutcome>, ScenarioSaveRefusal>
  > => {
    const saved = await savedDocument(
      context,
      input,
      "scenarioId",
      scenarioOf,
      saveCustomerScenario,
    );
    if ("kind" in saved) return saved;
    const { summary, changed } = saved;
    return {
      kind: "done",
      outcome: {
        scenarioId: summary.scenarioId,
        revision: summary.currentRevision,
        changed,
      },
    };
  },
});

type ScenarioDeleteRefusal =
  "customer_scenario_not_found" | "customer_scenario_stale";

const scenarioDeleteOutcome = Type.Object(
  {
    scenarioId: Type.String({ pattern: RECORD }),
    /** False: the store had no scenario with this id. */
    deleted: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenScenarioDelete = defineOperation({
  id: "kitchen_scenario.delete",
  title: { en: "Delete a scenario", ja: "シナリオを削除" },
  description:
    "Delete one saved scenario of the kitchen simulator with each of its versions, as an owner or an admin does in the Simulator. Give a scenarioId from kitchen_scenarios_read. expectedRevision: null. " +
    "No step gives a deleted scenario back. Its floor layout stays.",
  input: Type.Object(
    {
      scenarioId: Type.String({ pattern: RECORD }),
      expectedRevision: EXPECTED_EXISTING,
    },
    { additionalProperties: false },
  ),
  outcome: scenarioDeleteOutcome,
  refusals: {
    customer_scenario_not_found: SCENARIO_MISSING,
    customer_scenario_stale: SCENARIO_STALE,
  },
  subject: ({ scenarioId }) => ({ type: "kitchen_scenario", id: scenarioId }),
  authority: SCENARIO_AUTHORITY,
  // The input holds an id and a revision, and no text.
  content: {
    scope: SCOPE.scenarios,
    reaches: "organisation",
    readers: "asker",
  },
  // Each version goes with the scenario.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_scenarios_read",
  card: async (
    context: OperationCardContext<Env>,
    { scenarioId, expectedRevision },
  ): Promise<OperationCard<ScenarioDeleteRefusal>> => {
    const current = await scenarioOf(context, scenarioId);
    if (current === null) return refused("customer_scenario_not_found");
    const revision = current.summary.currentRevision;
    if (differs(expectedRevision, revision))
      return refused("customer_scenario_stale");
    return {
      kind: "card",
      facts: [
        ...scenarioFacts(current.document, null),
        countFact(LABELS.version, revision, null),
      ],
    };
  },
  say: {
    en: ({ deleted }) =>
      deleted
        ? "The scenario is deleted, with each of its versions."
        : "No scenario has this id. Nothing was deleted.",
    ja: ({ deleted }) =>
      deleted
        ? "シナリオとそのすべてのバージョンを削除しました。"
        : "このIDのシナリオはありません。何も削除していません。",
  },
  run: async (
    context: OperationContext<Env>,
    { scenarioId, expectedRevision },
  ): Promise<
    OperationRun<Static<typeof scenarioDeleteOutcome>, ScenarioDeleteRefusal>
  > => {
    const { env, scope } = context;
    const current = await scenarioOf(context, scenarioId);
    // A second run of a delete finds no scenario: the first run took it.
    if (current === null)
      return { kind: "done", outcome: { scenarioId, deleted: false } };
    const deleted = await deleteCustomerScenario(
      env,
      scope.database,
      scope.organisationId,
      scenarioId,
      expectedRevision ?? current.summary.currentRevision,
    );
    if (!deleted.ok) return because(deleted.error);
    return { kind: "done", outcome: { scenarioId, deleted: true } };
  },
});

const restoreInput = Type.Object(
  {
    scenarioId: Type.String({ pattern: RECORD }),
    /** The version whose content becomes the newest version. */
    version: Type.Integer({ minimum: 1 }),
    expectedRevision: EXPECTED_EXISTING,
  },
  { additionalProperties: false },
);

const restoreOutcome = Type.Object(
  {
    scenarioId: Type.String({ pattern: RECORD }),
    /** The newest version after the step. */
    revision: Type.Integer({ minimum: 1 }),
    /** The version that was the newest before the step. */
    replaced: Type.Integer({ minimum: 1 }),
    /** False: the newest version had this content already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenScenarioRestore = defineOperation({
  id: "kitchen_scenario.restore",
  title: { en: "Restore a version of a scenario", ja: "シナリオの版を復元" },
  description:
    "Make an older version of a saved scenario the newest version again, as an owner or an admin does in the version list of the Simulator. Give the scenarioId and a version from kitchen_scenario_read. expectedRevision: null. " +
    "No version is lost: the restore adds a version with the older content, and the floor layout of now. The same tool with the version of before takes it back.",
  input: restoreInput,
  outcome: restoreOutcome,
  refusals: SCENARIO_SAVE_REFUSALS,
  subject: ({ scenarioId }) => ({ type: "kitchen_scenario", id: scenarioId }),
  authority: SCENARIO_AUTHORITY,
  // The input holds ids and numbers, and no text.
  content: {
    scope: SCOPE.scenarios,
    reaches: "organisation",
    readers: "asker",
  },
  // A scenario is a trial plan, each version stays, and the restore of the
  // version of before gives its content back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "kitchen_scenario.restore",
    // A step that changed nothing has nothing to take back.
    input: ({ scenarioId }, { changed, replaced, revision }) => ({
      scenarioId,
      version: changed ? replaced : revision,
      expectedRevision: null,
    }),
  },
  readBack: "kitchen_scenario_read",
  card: async (
    context: OperationCardContext<Env>,
    { scenarioId, version, expectedRevision },
  ): Promise<OperationCard<ScenarioSaveRefusal>> => {
    const current = await scenarioOf(context, scenarioId);
    if (current === null) return refused("customer_scenario_not_found");
    const revision = current.summary.currentRevision;
    if (differs(expectedRevision, revision))
      return refused("customer_scenario_stale");
    if (version > revision) return refused("customer_scenario_not_found");
    return {
      kind: "card",
      facts: [
        titleFact(LABELS.scenario, null, current.document.title),
        {
          label: { en: "Content of version", ja: "内容のバージョン" },
          before: `${revision}`,
          after: `${version}`,
        },
      ],
    };
  },
  say: {
    en: ({ changed, revision }) =>
      changed
        ? `The older content is the newest version now, version ${String(revision)}.`
        : "The newest version has this content already.",
    ja: ({ changed, revision }) =>
      changed
        ? `以前の内容を最新のバージョン${String(revision)}にしました。`
        : "最新のバージョンはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    { scenarioId, version, expectedRevision },
  ): Promise<
    OperationRun<Static<typeof restoreOutcome>, ScenarioSaveRefusal>
  > => {
    const { env, scope, actor, now } = context;
    const current = await scenarioOf(context, scenarioId);
    if (current === null) return refused("customer_scenario_not_found");
    const replaced = current.summary.currentRevision;
    const restored = await restoreCustomerScenarioRevision(
      env,
      scope.database,
      scope.organisationId,
      scenarioId,
      version,
      expectedRevision ?? replaced,
      actor.member.userId,
      now,
    );
    if (!restored.ok) return because(restored.error);
    const { summary, changed } = restored.value;
    return {
      kind: "done",
      outcome: {
        scenarioId,
        revision: summary.currentRevision,
        replaced,
        changed,
      },
    };
  },
});
