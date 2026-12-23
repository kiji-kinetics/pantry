// What an agent reads of the Organisation (FND-12). Mika is a member of staff
// and may not change a shift. An administrator asks the agent why, hears which
// permission is missing and who can give it, and the owner gives it to Mika.
// Then the owner switches it off for everybody, and the agent says that too.
// The agent also says who works here, who is invited, what the setup needs,
// what one run may use, what an agent of the shop is told to do, how Pantry
// looks for the person, and what a support reference stands for. A person
// outside the shop gets nothing, and no read changes a row.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { recordProviderStartFailure } from "@kiji-kinetics/area-organisation-contract/server/provider-support-references";
import { runAgentOperation } from "@kiji-kinetics/conversation/data/agent-operation-runner";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import {
  accessControlPath,
  createGrant,
  enableCapability,
  mutationHeaders,
  readAccess,
} from "./access-route-support";
import { commerceWorkspace } from "./commerce-support";
import {
  installMemoryFixture,
  joinMember,
  postJson,
  type Member,
} from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";

const SHIFT = CAPABILITY_KEYS.rosterSave;
const INVITED = "kenta@example.test";
const FIRST_INSTRUCTIONS = "Count the butter each morning.";
const NEW_INSTRUCTIONS =
  "Count the butter and the flour each morning. Write what runs low.";

it(
  "tells an administrator why a member of staff may not change a shift, who can give the permission, and who works in the shop",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, outsider } = fixture;
    const { organisationId } = fixture;
    const mika = await joinMember(organisationId, "mika", "operator");
    const base = `/v1/control/organisations/${organisationId}`;
    const change = async (person: Member, path: string, body: unknown) => {
      const response = await exports.default.fetch(
        `https://localhost${base}${path}`,
        {
          method: "POST",
          headers: mutationHeaders(person.session),
          body: JSON.stringify(body),
        },
      );
      const answer: unknown = await response.json();
      expect(response.ok, `${path}: ${JSON.stringify(answer)}`).toBe(true);
      return answer;
    };

    await enableCapability(organisationId, owner.session, SHIFT);
    await change(owner, "/invitations", { email: INVITED, role: "operator" });
    await change(owner, "/access-control/ai-budget", {
      expectedRevision: 1,
      limits: { maxTokens: 300_000, maxWallMs: 90_000, maxToolCalls: 12 },
    });
    const stock = await morningAgent(owner, (command) =>
      change(owner, "/operations", command),
    );

    const agent = new ReadAgent();
    agent.listen();
    const before = await rowCounts(organisationId);

    // 1. Mika may not change a shift. The agent gives the reason of the Access
    //    page, the missing permission and the roles that can give it.
    const why = (question: string, personId: string | null = mika.personId) =>
      agent.ask(fixture, admin, {
        question,
        tool: "access_reason_read",
        input: { capabilityId: SHIFT, personId },
      });
    const refused = await why("なぜミカさんはシフトを変更できないのですか？");
    expect(refused.offeredFirst).not.toContain("access_reason_read");
    expect(refused.found.slice(0, 3)).toContain("access_reason_read");
    expect(refused.answer).toMatchObject({
      person: { personId: mika.personId, name: "mika", role: "operator" },
      capability: {
        capabilityId: SHIFT,
        name: "Change a shift",
        mode: "enabled",
      },
      answer: "denied",
      missing: ["grant"],
      changedBy: ["owner", "admin"],
    });

    // 2. The owner gives it to Mika in person, and the agent sees it.
    await createGrant(organisationId, owner.session, {
      subjectRef: {
        subjectRefId: await opaqueSubjectReference(organisationId, {
          kind: "person",
          firstId: mika.personId,
          secondId: null,
          revision: 1,
        }),
        revision: 1,
      },
      target: {
        kind: "platform",
        capabilityRef: { capabilityId: SHIFT, capabilityVersion: 1 },
      },
    });
    const given = await why(
      "Is Mika allowed to change a shift now? Why was it refused?",
    );
    expect(given.answer).toMatchObject({
      answer: "allowed",
      missing: [],
      places: { list: [{ place: null, answer: "allowed" }], more: false },
      heldBy: { list: [{ kind: "person", name: "mika", place: null }] },
    });
    // The administrator has no permission of their own: the same question
    // about the person who asks has the other answer, as on the Access page.
    const mine = await why("Why may I not change a shift myself?", null);
    expect(mine.found.slice(0, 3)).toContain("access_reason_read");
    expect(mine.answer).toMatchObject({
      person: { personId: admin.personId, role: "admin" },
      answer: "denied",
      missing: ["grant"],
      heldBy: { list: [{ name: "mika" }] },
    });
    const [place] = rowsOf(
      isRecord(mine.answer) ? mine.answer.places : null,
      "list",
    );
    expect(place).toMatchObject(
      await explainedOnPage(admin, organisationId, SHIFT),
    );

    // 3. Who may change a shift, and what may Mika do? The answers are the
    //    grants of the Access page.
    const holders = await agent.ask(fixture, admin, {
      question: "シフトを変更する権限があるのはだれですか？",
      tool: "access_read",
      input: { search: "シフト", personId: null },
    });
    expect(holders.found.slice(0, 3)).toContain("access_read");
    expect(
      rowsOf(holders.answer, "capabilities").find(
        (one) => isRecord(one) && one.capabilityId === SHIFT,
      ),
    ).toMatchObject({
      mode: "enabled",
      holderCount: 1,
      holders: [{ kind: "person", name: "mika" }],
      more: false,
    });
    const ofMika = await agent.ask(fixture, admin, {
      question: "What is Mika allowed to do in Pantry?",
      tool: "access_read",
      input: { search: null, personId: mika.personId },
    });
    expect(ofMika.found.slice(0, 3)).toContain("access_read");
    expect(ofMika.answer).toMatchObject({
      person: { name: "mika", role: "operator" },
    });
    expect(capabilityIds(ofMika.answer)).toEqual(
      await capabilitiesOnPage(owner, ["operator"], "mika"),
    );

    // 4. The owner switches it off for everybody.
    await enableCapability(organisationId, owner.session, SHIFT, "disabled");
    const off = await why(
      "ミカさんのシフト変更がまた拒否されました。理由は何ですか？",
    );
    expect(off.found.slice(0, 3)).toContain("access_reason_read");
    expect(off.answer).toMatchObject({
      capability: { mode: "disabled" },
      answer: "denied",
      missing: ["switched_off"],
    });

    // 5. Who works here, and who is invited? The members are those of the page.
    const team = await agent.ask(fixture, admin, {
      question: "この店のスタッフはだれですか？健太さんは招待を受けましたか？",
      tool: "members_read",
    });
    expect(team.found.slice(0, 3)).toContain("members_read");
    expect(team.answer).toMatchObject({
      youAre: admin.personId,
      invitations: {
        list: [{ email: INVITED, role: "operator" }],
        more: false,
      },
    });
    const members = await postJson(admin, `${base}/members`, null);
    expect(members.status).toBe(200);
    expect(
      rowsOf(isRecord(team.answer) ? team.answer.members : null, "list")
        .filter(isRecord)
        .map(({ personId, role }) => ({ personId, role })),
    ).toEqual(
      rowsOf(members.body, "members")
        .filter(isRecord)
        .map(({ personId, role }) => ({ personId, role })),
    );

    // 6. The setup, the limits of one run, and the agent of the morning.
    const shop = await agent.ask(fixture, admin, {
      question: "Which plan is our organisation on, and is the setup finished?",
      tool: "organisation_read",
    });
    expect(shop.found.slice(0, 3)).toContain("organisation_read");
    const page = await postJson(admin, base, null);
    expect(page.status).toBe(200);
    if (!isRecord(page.body) || !isRecord(page.body.organisation))
      throw new Error("No organisation on the page");
    expect(shop.answer).toMatchObject({
      name: page.body.organisation.name,
      plan: page.body.organisation.plan,
      environment: "development",
      state: "active",
      setup: {
        nextStep: isRecord(page.body.next_action)
          ? page.body.next_action.label
          : null,
        steps: rowsOf(page.body, "steps")
          .filter(isRecord)
          .map(({ step, kind }) => ({ step, state: kind })),
      },
    });
    // A new shop that nobody checked yet: the read says so and checks nothing.
    const newShop = {
      ...outsider,
      organisationId: await commerceWorkspace(outsider, "New bakery"),
    };
    const first = await readOnPage(newShop, "organisation.read", {});
    expect(first.body).toMatchObject({
      view: {
        name: "New bakery",
        state: "configuring",
        setup: {
          ready: false,
          checkedAt: null,
          blockers: [{ code: "readiness_not_evaluated", accountId: null }],
        },
      },
    });
    const checked = await fixtureDatabase()
      .prepare(
        "SELECT COUNT(*) AS count FROM organisation_readiness_assessment WHERE organisation_id = ?",
      )
      .bind(newShop.organisationId)
      .first<{ count: number }>();
    expect(checked?.count).toBe(0);
    const limits = await agent.ask(fixture, admin, {
      question: "エージェントは1回の実行でどのくらい働けますか？",
      tool: "ai_budget_read",
    });
    expect(limits.found.slice(0, 3)).toContain("ai_budget_read");
    expect(limits.answer).toMatchObject({
      tokens: 300_000,
      seconds: 90,
      toolCalls: 12,
    });
    const agents = await agent.ask(fixture, admin, {
      question: "毎朝5時に自動で動くエージェントはどれですか？",
      tool: "agents_read",
    });
    expect(agents.found.slice(0, 3)).toContain("agents_read");
    expect(agents.answer).toMatchObject({
      agents: [
        {
          agentId: stock.agentId,
          name: "Stock checker",
          state: "working",
          schedules: {
            list: [
              {
                every: "day",
                time: "05:00",
                timeZone: "Asia/Tokyo",
                on: true,
                place: "Stock",
              },
            ],
          },
          skills: { list: [{ title: "Count the stock" }] },
        },
      ],
      more: false,
    });
    const one = await agent.ask(fixture, admin, {
      question: "Who changed the instructions of the stock checker agent?",
      tool: "agent_read",
      input: { agentId: stock.agentId },
    });
    expect(one.found.slice(0, 3)).toContain("agent_read");
    expect(one.answer).toMatchObject({
      instructions: NEW_INSTRUCTIONS,
      permissions: { list: [CAPABILITY_KEYS.integrationDiscoveryRead] },
      versions: {
        list: [
          { version: 2, by: "memory-owner", instructions: NEW_INSTRUCTIONS },
          { version: 1, by: "memory-owner", instructions: FIRST_INSTRUCTIONS },
        ],
        more: false,
      },
    });

    // 7. The settings of the person who asks, and the number on a page after a
    //    connection failed. Nobody else has these settings.
    const patched = await exports.default.fetch(
      "https://localhost/v1/control/user/preferences/appearance",
      {
        method: "PATCH",
        headers: mutationHeaders(admin.session),
        body: JSON.stringify({
          expectedUserId: admin.userId,
          expectedRevision: 1,
          command: {
            kind: "set_appearance",
            value: { mode: "dark", palette: "espresso" },
          },
        }),
      },
    );
    expect(patched.status, await patched.clone().text()).toBe(200);
    const look = await agent.ask(fixture, admin, {
      question: "Is my Pantry set to dark mode?",
      tool: "preferences_read",
    });
    expect(look.found.slice(0, 3)).toContain("preferences_read");
    expect(look.answer).toEqual({
      language: "en",
      mode: "dark",
      theme: "espresso",
      kitchen: { mode: null, labels: "auto", smallMap: false },
      recipesShowMethod: false,
    });
    expect(
      (await readOnPage(viewer, "preferences.read", {})).body,
    ).toMatchObject({ view: { mode: "system", theme: "paper" } });
    expect(await preferenceRows(viewer)).toBe(0);
    const { supportReference } = await recordProviderStartFailure({
      db: fixtureDatabase(),
      organisationId,
      environment: "development",
      actorUserId: owner.userId,
      provider: "square",
      route: "/provider-attempts",
      reasonCode: "provider_unavailable",
      retryable: true,
      now: Date.now(),
    });
    const support = await agent.ask(fixture, admin, {
      question: `画面に${supportReference}と出ました。この番号は何ですか？もう一度試せますか？`,
      tool: "support_reference_read",
      input: { supportReference },
    });
    expect(support.found.slice(0, 3)).toContain("support_reference_read");
    expect(support.answer).toMatchObject({
      supportReference,
      provider: "square",
      reason: "provider_unavailable",
      retry: "retryable",
    });
    expect(
      (
        await readOnPage(newShop, "support_reference.read", {
          supportReference,
        })
      ).status,
    ).toBe(404);

    // 8. An unknown id is missing. A viewer reads the reason about themselves
    //    on the page, and a person outside the shop reads nothing.
    const missing = await Promise.all([
      readOnPage(admin, "agent.read", { agentId: "agent_unknown" }),
      readOnPage(admin, "access.read", { search: null, personId: "person_x" }),
      readOnPage(admin, "access_reason.read", {
        capabilityId: "shop.not_real",
        personId: null,
      }),
      readOnPage(admin, "access_reason.read", {
        capabilityId: SHIFT,
        personId: outsider.personId,
      }),
    ]);
    expect(missing.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    const own = await readOnPage(viewer, "access_reason.read", {
      capabilityId: SHIFT,
      personId: null,
    });
    expect(own.body).toMatchObject({
      view: { person: { personId: viewer.personId, role: "viewer" } },
    });
    const closed = await Promise.all(
      [
        "members.read",
        "organisation.read",
        "agents.read",
        "ai_budget.read",
      ].map((id) => readOnPage(outsider, id, {})),
    );
    expect(closed.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect(JSON.stringify(closed)).not.toContain("mika");
    expect(await rowCounts(organisationId)).toEqual({
      ...before,
      access_grant: before.access_grant + 1,
    });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-organisation.json",
      {
        method: "PUT",
        body: JSON.stringify({
          refused: refused.answer,
          given: given.answer,
          switchedOff: off.answer,
          holders: holders.answer,
          members: team.answer,
          organisation: shop.answer,
          limits: limits.answer,
          agents: agents.answer,
          agent: one.answer,
          preferences: look.answer,
          support: support.answer,
          missing: missing.map(({ status }) => status),
          outsideTheShop: closed.map(({ status }) => status),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

/** An agent that counts the stock each morning, as the Portal makes it. */
async function morningAgent(
  owner: Member,
  run: (command: Record<string, unknown>) => Promise<unknown>,
): Promise<Readonly<{ agentId: string }>> {
  const created = async (
    command: Record<string, unknown>,
    list: string,
    id: string,
  ): Promise<string> => {
    const answer = await run(command);
    const operations = isRecord(answer) ? answer.operations : null;
    const [row] = rowsOf(operations, list).filter(isRecord);
    const value = row?.[id];
    if (typeof value !== "string") throw new Error(`No ${id} in ${list}`);
    return value;
  };
  const areaId = await created(
    { kind: "create_area", name: "Stock", purpose: "Check the stock." },
    "areas",
    "areaId",
  );
  const skillId = await created(
    {
      kind: "create_skill",
      title: "Count the stock",
      markdownBody: "Count each shelf from left to right.",
      sensitivity: "ordinary",
    },
    "skills",
    "skillId",
  );
  const definition = {
    requestedCapabilities: [CAPABILITY_KEYS.integrationDiscoveryRead],
    skillRefs: [{ skillId, revision: 1 }],
  };
  const agentId = await created(
    {
      kind: "create_agent_definition",
      displayName: "Stock checker",
      role: "coordinator",
      purpose: "Check the stock before the bake.",
      instructions: FIRST_INSTRUCTIONS,
      ...definition,
    },
    "definitions",
    "agentDefinitionId",
  );
  await run({
    kind: "publish_agent_definition_revision",
    agentDefinitionId: agentId,
    expectedRevision: 1,
    instructions: NEW_INSTRUCTIONS,
    ...definition,
  });
  const installationId = await created(
    {
      kind: "install_agent",
      agentDefinitionId: agentId,
      definitionRevision: 2,
      areaId,
      responsibility: "Count the stock each morning.",
      scopeIds: [],
      policyRevision: 1,
      grantedCapabilities: definition.requestedCapabilities,
    },
    "installations",
    "installationId",
  );
  // The Portal asks for a published scope of Commerce, which this shop has not.
  const scheduled = await runAgentOperation({
    env,
    scope: await requireOrganisationExecutionScope(env, owner.organisationId),
    operationId: "schedule_stock_morning",
    operation: {
      kind: "configure_schedule_binding",
      areaId,
      installationId,
      scopeIds: [],
      spec: { cadence: "daily", timeOfDay: "05:00", timezone: "Asia/Tokyo" },
      enabled: true,
      instructionBody: "Count the butter and the flour.",
    },
    actor: {
      userId: owner.userId,
      personId: owner.personId,
      role: "owner",
      origin: {
        kind: "control_session",
        controlSessionId: owner.session.session.controlSessionId,
      },
    },
    now: Date.now(),
  });
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error));
  return { agentId };
}

/** The answer that the Access page gets for the person who asks. */
async function explainedOnPage(
  person: Member,
  organisationId: string,
  capabilityId: string,
): Promise<Readonly<{ answer: unknown; reason: unknown; nextStep: unknown }>> {
  const access = await readAccess(organisationId, person.session);
  const grant = rowsOf(access.grants, "items").find(
    (item) =>
      isRecord(item) &&
      isRecord(item.capability) &&
      item.capability.capabilityId === capabilityId,
  );
  if (!isRecord(grant) || !isRecord(grant.resource))
    throw new Error("No grant on the Access page");
  const response = await exports.default.fetch(
    `${accessControlPath(organisationId)}/explain`,
    {
      method: "POST",
      headers: mutationHeaders(person.session),
      body: JSON.stringify({
        kind: "capability",
        authoritySubjectRef: {
          subjectRefId: await opaqueSubjectReference(person.organisationId, {
            kind: "person",
            firstId: person.personId,
            secondId: null,
            revision: 1,
          }),
          revision: 1,
        },
        capabilityRef: { capabilityId, capabilityVersion: 1 },
        targetRef: {
          targetRefId: grant.resource.targetRefId,
          revision: grant.resource.revision,
        },
      }),
    },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || !isRecord(body.explanation))
    throw new Error(`No explanation: ${JSON.stringify(body)}`);
  const { kind, reason, remediation } = body.explanation;
  return { answer: kind, reason, nextStep: remediation };
}

/** The capabilities that the Access page gives to a role or to a person. */
async function capabilitiesOnPage(
  person: Member,
  roles: readonly string[],
  name: string,
): Promise<readonly string[]> {
  const labels: Readonly<Record<string, string>> = { operator: "Operators" };
  const access = await readAccess(person.organisationId, person.session);
  const held = rowsOf(access.grants, "items")
    .filter(isRecord)
    .filter(
      ({ subject, lifecycle }) =>
        isRecord(lifecycle) &&
        lifecycle.kind === "active" &&
        isRecord(subject) &&
        (subject.label === name ||
          roles.some((role) => subject.label === labels[role])),
    )
    .map(({ capability }) =>
      isRecord(capability) ? String(capability.capabilityId) : "",
    );
  return [...new Set(held)].sort();
}

function capabilityIds(view: unknown): readonly string[] {
  return rowsOf(view, "capabilities")
    .filter(isRecord)
    .map(({ capabilityId }) => String(capabilityId))
    .sort();
}

/** The stored settings of a person: a read must not store the defaults. */
async function preferenceRows({ userId }: Member): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM user_preferences WHERE user_id = ?",
  )
    .bind(userId)
    .first<{ count: number }>();
  return row?.count ?? -1;
}

/** The rows of the shop in the tables that these pages can write. */
async function rowCounts(organisationId: string) {
  const tables = [
    "access_grant",
    "organisation_readiness_assessment",
    "organisation_invitation",
    "service_role_grant",
    "agent_definition_revision",
    "agent_installation",
  ] as const;
  const counts = await Promise.all(
    tables.map((table) =>
      fixtureDatabase()
        .prepare(
          `SELECT COUNT(*) AS count FROM ${table} WHERE organisation_id = ?`,
        )
        .bind(organisationId)
        .first<{ count: number }>(),
    ),
  );
  return Object.fromEntries(
    tables.map((table, index) => [table, counts[index]?.count ?? -1]),
  ) as Record<(typeof tables)[number], number>;
}
