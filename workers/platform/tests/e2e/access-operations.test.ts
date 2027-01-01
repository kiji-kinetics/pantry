import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { readAccess } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { commerceClient } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture, postJson, type Member } from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { allowWithPasskey, operateSignedIn } from "./passkey-support";
import { rowsOf } from "./read-journey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { toolValue } from "./tool-answer-support";

const ROSTER = CAPABILITY_KEYS.rosterSave;
const MEMBERS = CAPABILITY_KEYS.organisationMemberManage;
const ACCESS = CAPABILITY_KEYS.organisationAccessManage;

it(
  "lets the owner invite a baker and let admins change the roster with the agent, one passkey tap for each step, and gives the page the same steps",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const base = controlBase(organisationId);
    const database = organisationDatabase(organisationId);
    const baker = await commerceClient(`access-baker-${crypto.randomUUID()}`);
    const email = baker.identity.email;
    const personOfBaker: Record<string, unknown> = { role: "admin" };
    const openRoster = {
      changes: [
        { kind: "mode", capabilityId: ROSTER, mode: "enabled" },
        { kind: "grant", capabilityId: ROSTER, holder: { role: "admin" } },
      ],
    };
    const journey = installScriptedModel({
      INVITEBAKER: {
        tool: "member_invite",
        args: { email, role: "viewer" },
        ask: [MEMBERS],
      },
      PROMOTEBAKER: {
        tool: "member_role_set",
        args: personOfBaker,
        ask: [MEMBERS],
      },
      OPENROSTER: { tool: "access_change", args: openRoster, ask: [ACCESS] },
      ADDMIO: {
        tool: "roster_people_set",
        args: {
          people: [
            {
              personId: `staff_${crypto.randomUUID()}`,
              before: null,
              after: { name: "Mio", role: "Baker", archived: false },
            },
          ],
        },
        ask: [ROSTER],
      },
    });
    const cardOf = async (person: Member) => {
      const [card, ...others] = await waitingOperations(fixture, person);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error("No card waits for this person");
      return card;
    };
    const askAgent = async (word: string, operation: string) => {
      const chat = await scriptedChat(fixture, owner, word);
      expect(toolValue(lastScriptedOutput(journey, word))).toMatchObject({
        kind: "operation_staged",
        operation,
      });
      const card = await cardOf(owner);
      expect(card).toMatchObject({ operation, level: 4 });
      expect(
        await decideOperation(fixture, owner, card, "allow"),
      ).toMatchObject({
        status: 401,
        body: { error: "approval_step_up_required" },
      });
      return { chat, card };
    };
    const tap = async ({
      chat,
      card,
    }: Awaited<ReturnType<typeof askAgent>>) => {
      const allowed = await allowWithPasskey(organisationId, owner, card);
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
      await agentKnowsTheEnd(owner, chat);
      expect(await waitingOperations(fixture, owner)).toEqual([]);
      return allowed.body;
    };
    const openInvitations = async () => {
      const read = await postJson(
        owner,
        `/v1/control/organisations/${organisationId}/invitations`,
        null,
      );
      return rowsOf(read.body, "invitations").filter(isRecord);
    };

    const invitation = await askAgent("INVITEBAKER", "member.invite");
    expect(invitation.card.facts).toMatchObject([
      { label: { en: "Google account" }, after: email, written: true },
      {
        label: { en: "Role", ja: "役割" },
        after: { en: "Viewer", ja: "閲覧者" },
      },
      { label: { en: "Invitation" } },
    ]);
    expect(await openInvitations()).toEqual([]);
    const invited = await tap(invitation);
    expect(journey.followUps.at(-1)).toContain("New link");
    const [open, ...more] = await openInvitations();
    expect(more).toEqual([]);
    expect(open).toMatchObject({ invitedEmail: email, role: "viewer" });
    const invitationId = String(open?.organisationInvitationId);
    const again = await operate(fixture, admin, "member.invite", {
      email: email.toUpperCase(),
      role: "viewer",
    });
    expect(again).toMatchObject({
      status: 200,
      body: { outcome: { invitationId, already: true } },
    });

    const linkPath = `${base}/invitations/${invitationId}/link`;
    expect((await send(linkPath, viewer.session, "POST", {})).status).toBe(404);
    const link = await send(linkPath, owner.session, "POST", {});
    expect(link.status).toBe(200);
    const token = isRecord(link.body) ? String(link.body.token) : "";
    expect(token.length).toBeGreaterThan(40);
    const joined = await send(
      `${base}/invitations/${invitationId}/accept`,
      baker.session,
      "POST",
      { token },
    );
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    expect(
      await operate(fixture, owner, "member.invite", { email, role: "viewer" }),
    ).toMatchObject({
      status: 409,
      body: {
        error: "already_member",
        words: { ja: expect.stringContaining("メンバー") },
      },
    });
    const stored = await database
      .prepare(
        "SELECT person_id AS personId FROM service_role_grant WHERE organisation_id = ? AND user_id = ?",
      )
      .bind(organisationId, baker.identity.userId)
      .first<{ personId: string }>();
    if (stored === null) throw new Error("The baker is no member");
    const bakerMember: Member = {
      ...baker,
      organisationId,
      userId: baker.identity.userId,
      personId: stored.personId,
    };
    for (const person of [viewer, bakerMember])
      expect(
        (await operate(fixture, person, "access.change", openRoster)).status,
      ).toBeGreaterThanOrEqual(403);
    personOfBaker.personId = stored.personId;
    const promoted = await tap(
      await askAgent("PROMOTEBAKER", "member.role_set"),
    );
    expect(promoted).toMatchObject({
      outcome: { role: "admin", before: "viewer" },
    });

    const rosterAccess = async () => {
      const view = await readAccess(organisationId, owner.session);
      const capability = rowsOf(view, "capabilities")
        .filter(isRecord)
        .find(
          ({ definition }) =>
            isRecord(definition) && definition.capabilityId === ROSTER,
        );
      const grants = rowsOf(view.grants, "items")
        .filter(isRecord)
        .filter(
          (grant) =>
            isRecord(grant.capability) &&
            grant.capability.capabilityId === ROSTER &&
            isRecord(grant.lifecycle) &&
            grant.lifecycle.kind === "active",
        );
      return {
        revision: view.revision,
        mode: capability?.mode,
        grants: grants.map(({ grantId }) => String(grantId)),
      };
    };
    const closed = { mode: "disabled", grants: [] };
    expect(await rosterAccess()).toMatchObject(closed);
    const opening = await askAgent("OPENROSTER", "access.change");
    expect(JSON.stringify(opening.card.facts)).not.toContain(ROSTER);
    expect(await rosterAccess()).toMatchObject(closed);
    const opened = await tap(opening);
    const now = await rosterAccess();
    expect(now).toMatchObject({ mode: "enabled" });
    expect(now.grants).toHaveLength(1);

    const pressed = await operate(fixture, owner, "access.change", openRoster);
    expect(pressed).toMatchObject({
      status: 200,
      body: { outcome: { changed: false } },
    });
    expect(await rosterAccess()).toEqual(now);
    await scriptedChat(fixture, bakerMember, "ADDMIO");
    expect(toolValue(lastScriptedOutput(journey, "ADDMIO"))).toMatchObject({
      kind: "operation_staged",
      operation: "roster.people_set",
    });

    const fixedMode = CAPABILITY_CATALOGUE.find(
      ({ policyModes }) => policyModes === "enabled_disabled",
    );
    const refusals = {
      unsupportedMode: await operate(fixture, admin, "access.change", {
        changes: [
          {
            kind: "mode",
            capabilityId: fixedMode?.capabilityId,
            mode: "approval_required",
          },
        ],
      }),
      unknownField: await operate(fixture, admin, "access.change", {
        changes: [
          {
            kind: "grant",
            capabilityId: ROSTER,
            holder: { role: "viewer" },
            everywhere: true,
          },
        ],
      }),
      noTokens: await operate(fixture, admin, "ai_budget.set", {
        tokens: 0,
        seconds: 180,
        toolCalls: 20,
      }),
    };
    expect(
      Object.values(refusals).map(({ status }) => status),
      JSON.stringify(refusals),
    ).toEqual([422, 422, 422]);
    expect(await rosterAccess()).toEqual(now);

    await database
      .prepare(
        "DELETE FROM organisation_capability_policy WHERE organisation_id = ? AND capability_id = ?",
      )
      .bind(organisationId, CAPABILITY_KEYS.shopDayClose)
      .run();
    const defaults = await operateSignedIn(
      organisationId,
      admin,
      "access_defaults.apply",
      {},
    );
    expect(defaults, JSON.stringify(defaults.body)).toMatchObject({
      status: 200,
      body: { outcome: { added: 1 } },
    });
    const { grants } = await readAccess(organisationId, admin.session);
    const baseline = rowsOf(grants, "items")
      .filter(isRecord)
      .find(
        ({ actions, provenance }) =>
          isRecord(actions) &&
          actions.kind === "revoke_grant" &&
          isRecord(provenance) &&
          provenance.kind === "baseline",
      );
    if (baseline === undefined) throw new Error("No access of the defaults");
    const ended = await operateSignedIn(
      organisationId,
      admin,
      "access.change",
      { changes: [{ kind: "revoke", grantId: baseline.grantId }] },
    );
    expect(ended).toMatchObject({
      status: 200,
      body: { outcome: { revoked: [{ grantId: baseline.grantId }] } },
    });
    expect(
      await operate(fixture, admin, "access_defaults.apply", {}),
    ).toMatchObject({ status: 200, body: { outcome: { added: 0 } } });

    const second = await operateSignedIn(
      organisationId,
      admin,
      "member.invite",
      { email: "temp@example.test", role: "operator" },
    );
    const secondId =
      isRecord(second.body) && isRecord(second.body.outcome)
        ? String(second.body.outcome.invitationId)
        : "";
    const revoked = await operate(fixture, admin, "invitation.revoke", {
      invitationId: secondId,
    });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect(await openInvitations()).toEqual([]);
    expect(
      (
        await send(
          `${base}/invitations/${secondId}/link`,
          owner.session,
          "POST",
          {},
        )
      ).status,
    ).toBe(409);

    const tables = await keptText(token, [env.DB, database]);
    expect(tables).toEqual([]);
    expect(JSON.stringify(journey)).not.toContain(token);

    await writeArtifact("access-operations/invite-and-open.json", {
      invitationCard: invitation.card.facts,
      invited,
      promoted,
      accessCard: opening.card.facts,
      opened,
      secondPress: pressed.body,
      refusals,
      defaults: defaults.body,
      ended: ended.body,
      followUps: journey.followUps,
    });
  },
);

type Database = Pick<D1Database, "prepare">;

async function keptText(
  text: string,
  databases: readonly Database[],
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const database of databases) {
    const tables = await database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'",
      )
      .all<{ name: string }>();
    expect(tables.results.length).toBeGreaterThan(20);
    for (const { name } of tables.results) {
      const rows = await database.prepare(`SELECT * FROM "${name}"`).all();
      if (JSON.stringify(rows.results).includes(text)) found.push(name);
    }
  }
  return found;
}
