import { expect, it } from "vitest";
import { Value } from "typebox/value";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  newConversationId,
  newStaffPersonId,
} from "@kiji-kinetics/control-api";
import { agentCapability } from "@kiji-kinetics/operations/operation";
import { isRecord } from "@kiji-kinetics/std";
import {
  roleReaches,
  type ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";

import { OPERATION_REGISTRY } from "../../src/operations";
import { READ_REGISTRY } from "../../src/reads";
import { writeArtifact } from "./bake-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { addBaker, grantToRoles, operate } from "./operation-support";
import {
  openReadShop,
  pageOnScreen,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";

type Schema = Readonly<Record<string, unknown>>;

type Use = Readonly<{ byPage: boolean; byAgent: boolean }>;

type ShortEntry = Use &
  Readonly<{
    id: string;
    kind: "read" | "operation";
    title: Readonly<{ en: string; ja: string }>;
    level: number;
  }>;

type FullEntry = Use &
  Readonly<{
    id: string;
    kind: "read" | "operation" | "too_large";
    input: Schema;
    view?: Schema;
  }>;

const AGENT_OPERATIONS = OPERATION_REGISTRY.list.filter(
  ({ humanOnly }) => humanOnly === null,
);
const PEOPLE_ONLY = OPERATION_REGISTRY.list.filter(
  ({ humanOnly }) => humanOnly !== null,
);
const READ_IDS = sorted(READ_REGISTRY.list);
const OPERATION_IDS = sorted(AGENT_OPERATIONS);

const READS_OF_THREE_AREAS = [
  "discounts.read",
  "menu_publication.read",
  "shop_day.read",
];
const PAYOUTS = "supplier_payouts.read";
const ROSTER_STEP = "roster.people_set";

it(
  "tells an owner, staff and a viewer what each may read and change on a page and through the agent, with schemas that the answers and an input obey",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const operator = await joinMember(organisationId, "catalogue", "operator");
    await openReadShop(owner);

    const ownerBefore = await listed(owner);
    expect(idsOf(ownerBefore, "operation")).not.toContain(
      "purchase_request.update",
    );
    expect((await entryOf(owner, "purchase_request.update")).status).toBe(404);
    expect(entryIn(ownerBefore, "discount.create")).toMatchObject({
      byPage: true,
      byAgent: false,
    });
    expect(idsOf(ownerBefore, "read")).not.toContain(PAYOUTS);
    expect((await entryOf(owner, PAYOUTS)).status).toBe(404);
    expect(
      await readOnPage(owner, PAYOUTS, { supplierId: null, window: null }),
    ).toMatchObject({
      status: 403,
      body: { error: "read_permission_missing" },
    });

    await grantToRoles(owner, [
      ...AGENT_OPERATIONS.map(agentCapability),
      CAPABILITY_KEYS.commerceSupplierPayoutRead,
    ]);
    const ownerNow = await listed(owner);
    expect(idsOf(ownerNow, "read")).toEqual(READ_IDS);
    expect(idsOf(ownerNow, "operation")).toEqual(OPERATION_IDS);
    expect(entryIn(ownerNow, "purchase_request.update")).toMatchObject({
      byPage: true,
      byAgent: true,
    });
    expect((await entryOf(operator, "purchase_request.update")).status).toBe(
      404,
    );
    expect(ownerNow.filter((entry) => !entry.byPage || !entry.byAgent)).toEqual(
      [],
    );
    for (const { id } of PEOPLE_ONLY)
      expect((await entryOf(owner, id)).status, id).toBe(404);

    const entries = new Map<string, FullEntry>();
    for (const { id } of ownerNow) {
      const read = await entryOf(owner, id);
      expect(read.status, `${id} ${JSON.stringify(read.body)}`).toBe(200);
      entries.set(id, viewOf(read.body) as FullEntry);
    }
    expect(
      [...entries.values()].filter(({ kind }) => kind === "too_large"),
    ).toEqual([]);
    for (const read of READ_REGISTRY.list)
      expect(entries.get(read.id)).toMatchObject({
        kind: "read",
        tool: read.id.replace(".", "_"),
        title: read.title,
        description: read.description,
        words: read.words,
        role: read.role,
        readers: read.readers,
        capability: read.needs?.capability ?? null,
        byPage: true,
        byAgent: true,
      });
    for (const operation of AGENT_OPERATIONS)
      expect(entries.get(operation.id)).toMatchObject({
        kind: "operation",
        title: operation.title,
        description: operation.description,
        words: operation.words,
        role: operation.authority.role,
        capability: operation.authority.capability,
        byPage: true,
        byAgent: true,
        ...(typeof operation.level === "number"
          ? { level: operation.level, levelByInput: false }
          : { levelByInput: true }),
      });

    const viewerNow = await listed(viewer);
    expect(viewerNow.length).toBeLessThan(ownerNow.length);
    expect(idsOf(viewerNow, "operation")).toEqual([]);
    expect(idsOf(viewerNow, "read")).toEqual(
      sorted(
        READ_REGISTRY.list.filter(
          ({ role, needs }) => roleReaches("viewer", role) && needs === null,
        ),
      ),
    );
    expect(
      await readOnPage(viewer, "memories.read", { state: "all" }),
    ).toMatchObject({
      status: 403,
      body: { error: "read_permission_missing" },
    });
    const byRole: Record<string, readonly ShortEntry[]> = {
      owner: ownerNow,
      admin: await listed(admin),
      operator: await listed(operator),
      viewer: viewerNow,
    };
    for (const [role, list] of Object.entries(byRole))
      for (const { id, kind } of list) {
        const lowest =
          kind === "read"
            ? READ_REGISTRY.find(id)?.role
            : OPERATION_REGISTRY.find(id)?.authority.role;
        expect(lowest, id).toBeDefined();
        expect(
          roleReaches(role as ControlRole, lowest ?? "owner"),
          `${role} ${id}`,
        ).toBe(true);
      }

    const behind = await readOnPage(viewer, "definitions.read", {
      kind: null,
      text: null,
      after: "discount.create",
    });
    expect(rowsOf(viewOf(behind.body), "entries")).toMatchObject(
      viewerNow
        .filter(({ id }) => id > "discount.create")
        .slice(0, 60)
        .map(({ id }) => ({ id })),
    );

    expect(idsOf(viewerNow, "read")).not.toContain("discounts.read");
    expect((await entryOf(viewer, "discounts.read")).status).toBe(404);
    const closedRead = await readOnPage(viewer, "discounts.read", {});
    expect(closedRead.status, JSON.stringify(closedRead.body)).toBe(403);
    const create = requireEntry(entries, "discount.create");
    const discount = inputFrom(create.input, {
      title: "Catalogue offer",
      code: "CATALOGUE10",
      offer: { kind: "percent", percent: 10 },
    });
    expect((await entryOf(viewer, "discount.create")).status).toBe(404);
    const closedChange = await operate(
      fixture,
      viewer,
      "discount.create",
      discount,
    );
    expect(closedChange.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    const noTitle = Object.fromEntries(
      Object.entries(discount).filter(([name]) => name !== "title"),
    );
    expect(Value.Check(create.input, noTitle)).toBe(false);
    expect(
      (await operate(fixture, owner, "discount.create", noTitle)).body,
    ).toMatchObject({ error: "operation_input_invalid" });
    const made = await operate(fixture, owner, "discount.create", discount);
    expect(made.status, JSON.stringify(made.body)).toBe(200);

    const checked: Record<string, number> = {};
    const outside: string[] = [];
    for (const entry of entries.values()) {
      if (entry.view === undefined || !Value.Check(entry.input, {})) continue;
      const answer = await readOnPage(owner, entry.id, {});
      checked[entry.id] = answer.status;
      if (
        answer.status === 200 &&
        !Value.Check(entry.view, viewOf(answer.body))
      )
        outside.push(entry.id);
    }
    expect(outside).toEqual([]);
    expect(
      READS_OF_THREE_AREAS.map((id) => [id, checked[id]]),
      JSON.stringify(checked),
    ).toEqual(READS_OF_THREE_AREAS.map((id) => [id, 200]));
    const discounts = await readOnPage(owner, "discounts.read", {});
    expect(rowsOf(viewOf(discounts.body), "discounts")).toMatchObject([
      { title: "Catalogue offer", code: "CATALOGUE10", state: "active" },
    ]);

    const agent = new ReadAgent();
    agent.listen();
    const asked = await agent.ask(fixture, owner, {
      question: "Which operations for a discount may I use?",
      search: "What can Pantry do for me?",
      tool: "definitions_read",
      input: { kind: "operation", text: "discount", after: null },
    });
    expect(asked.offeredFirst).not.toContain("definitions_read");
    expect(asked.found).toContain("definitions_read");
    expect(entryIn(rowsOf(asked.answer, "entries"), "discount.create")).toEqual(
      entryIn(ownerNow, "discount.create"),
    );
    const detail = await agent.ask(fixture, owner, {
      question: "What input does the operation discount.create take?",
      tool: "definition_read",
      input: { id: "discount.create" },
    });
    expect(detail.found.slice(0, 3)).toContain("definition_read");
    expect(detail.answer).toEqual(create);

    const rosterStep = { id: ROSTER_STEP, byPage: true, byAgent: false };
    expect(entryIn(byRole.operator ?? [], ROSTER_STEP)).toMatchObject(
      rosterStep,
    );
    await addBaker(operator, newStaffPersonId());
    const rosterTool = ROSTER_STEP.replace(".", "_");
    const steps = {
      search: `definitions_read ${rosterTool}`,
      tool: "definitions_read",
      input: { kind: "operation", text: "roster people", after: null },
    };
    const operatorTurn = await agent.askIn(
      fixture,
      operator,
      newConversationId(),
      {
        ...steps,
        question: "Can you add a baker to the roster for me?",
        onScreen: pageOnScreen("order-queue", null, "counter-tablet"),
      },
    );
    expect(operatorTurn.found).toContain("definitions_read");
    expect(operatorTurn.found).not.toContain(rosterTool);
    expect(
      entryIn(rowsOf(operatorTurn.answer, "entries"), ROSTER_STEP),
    ).toMatchObject(rosterStep);
    const ownerTurn = await agent.ask(fixture, owner, {
      ...steps,
      question: "Is a new baker on the roster something you can do?",
    });
    expect(ownerTurn.found).toContain(rosterTool);
    expect(
      entryIn(rowsOf(ownerTurn.answer, "entries"), ROSTER_STEP),
    ).toMatchObject({ byPage: true, byAgent: true });

    const snapshot = "device_snapshot.take";
    const cameraBefore = await entryOf(operator, snapshot);
    expect(cameraBefore.status).toBe(404);
    await grantToRoles(owner, [CAPABILITY_KEYS.deviceCameraRead], ["operator"]);
    const cameraGranted = await entryOf(operator, snapshot);
    expect(cameraGranted.body).toMatchObject({
      view: { id: snapshot, byPage: true, byAgent: false },
    });

    const sizes = [...entries.values()].map((entry) => ({
      id: entry.id,
      bytes: new TextEncoder().encode(JSON.stringify(entry)).byteLength,
    }));
    const access = [];
    for (const operation of OPERATION_REGISTRY.list) {
      const { id, authority, humanOnly } = operation;
      const operators = byRole.operator?.find(hasId.bind(null, id));
      access.push({
        id,
        role: authority.role,
        decideRole: authority.decideRole ?? authority.role,
        capability: authority.capability,
        humanOnly,
        operatorPage: operators?.byPage ?? false,
        operatorChat: operators?.byAgent ?? false,
      });
    }
    await writeArtifact("plan-230/catalogue.json", {
      access,
      roles: {
        ownerBeforeGrants: countsOf(ownerBefore),
        ...Object.fromEntries(
          Object.entries(byRole).map(([role, list]) => [role, countsOf(list)]),
        ),
      },
      registries: {
        reads: READ_REGISTRY.list.length,
        readsThatNeedACapability: READ_REGISTRY.list.flatMap(({ id, needs }) =>
          needs === null ? [] : [{ id, capability: needs.capability }],
        ),
        operations: AGENT_OPERATIONS.length,
        peopleOnly: PEOPLE_ONLY.map(({ id }) => id),
      },
      camera: { before: cameraBefore.status, granted: cameraGranted.body },
      operationsByLevel: Object.fromEntries(
        [1, 2, 3, 4].map((level) => [
          level,
          ownerNow.filter(
            (entry) => entry.kind === "operation" && entry.level === level,
          ).length,
        ]),
      ),
      largestEntry: sizes.reduce((one, other) =>
        other.bytes > one.bytes ? other : one,
      ),
      readsCheckedAgainstTheirView: checked,
      operationRun: { input: discount, answer: made.body },
      agent: { found: asked.found, entry: detail.answer },
      operatorTurn: {
        found: operatorTurn.found,
        entry: entryIn(rowsOf(operatorTurn.answer, "entries"), ROSTER_STEP),
      },
      ownerTurn: {
        found: ownerTurn.found,
        entry: entryIn(rowsOf(ownerTurn.answer, "entries"), ROSTER_STEP),
      },
    });
  },
);

function hasId(id: string, entry: ShortEntry): boolean {
  return entry.id === id;
}

async function listed(
  person: Member,
  filter: Readonly<{ kind: string | null; text: string | null }> = {
    kind: null,
    text: null,
  },
): Promise<readonly ShortEntry[]> {
  const entries: ShortEntry[] = [];
  for (let after: string | null = null; ;) {
    const page = await readOnPage(person, "definitions.read", {
      ...filter,
      after,
    });
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    const view = viewOf(page.body) as Readonly<{
      entries: readonly ShortEntry[];
      more: boolean;
      next: string | null;
      total: number;
    }>;
    entries.push(...view.entries);
    if (!view.more) {
      expect(view.total).toBe(entries.length);
      return entries;
    }
    after = view.next;
  }
}

function entryOf(person: Member, id: string): ReturnType<typeof readOnPage> {
  return readOnPage(person, "definition.read", { id });
}

function requireEntry(
  entries: ReadonlyMap<string, FullEntry>,
  id: string,
): FullEntry {
  const entry = entries.get(id);
  if (entry === undefined) throw new Error(`The catalogue has no ${id}`);
  return entry;
}

function idsOf(
  entries: readonly ShortEntry[],
  kind: ShortEntry["kind"],
): readonly string[] {
  return entries.filter((entry) => entry.kind === kind).map(({ id }) => id);
}

function countsOf(entries: readonly ShortEntry[]) {
  return Object.fromEntries(
    (["read", "operation"] as const).map((kind) => {
      const ofKind = entries.filter((entry) => entry.kind === kind);
      return [
        kind,
        {
          listed: ofKind.length,
          byPage: ofKind.filter(({ byPage }) => byPage).length,
          byAgent: ofKind.filter(({ byAgent }) => byAgent).length,
        },
      ];
    }),
  );
}

function sorted(list: readonly Readonly<{ id: string }>[]): readonly string[] {
  return list.map(({ id }) => id).sort();
}

function entryIn(entries: readonly unknown[], id: string): unknown {
  return entries.find((entry) => isRecord(entry) && entry.id === id);
}

function viewOf(body: unknown): unknown {
  return isRecord(body) ? body.view : null;
}

function inputFrom(
  schema: Schema,
  facts: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const { properties, required } = schema;
  if (!isRecord(properties) || !Array.isArray(required))
    throw new Error("The input schema is no object");
  const input = Object.fromEntries(
    required.map((name: string) => {
      if (name in facts) return [name, facts[name]];
      const field = properties[name] as Schema;
      const empty = [null, false].find((value) => Value.Check(field, value));
      if (empty === undefined) throw new Error(`${name} needs a fact`);
      return [name, empty];
    }),
  );
  expect(Value.Check(schema, input), JSON.stringify(input)).toBe(true);
  return input;
}
