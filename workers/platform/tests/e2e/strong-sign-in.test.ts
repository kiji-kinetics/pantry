import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { APPROVAL_GRANT_COOKIE } from "@kiji-kinetics/control/worker/authorization";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { commerceHeaders } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  allowWithPasskey,
  askToSignIn,
  passkeyOf,
  readPasskeyList,
  registerPasskey,
  signInAgainWithGoogle,
  SoftwarePasskey,
} from "./passkey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";

const USER_PRESENT_ONLY = 0x01;

it(
  "lets a person confirm the role of a member with one tap of their passkey, refuses each other answer, and lets an agent propose the removal that the person who asked confirms with a passkey or with Google",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const baker = await joinMember(organisationId, "sign-in-baker", "operator");
    const roleOf = async (member: Member) => {
      const read = await send(
        `${controlBase(organisationId)}/members`,
        owner.session,
        "GET",
      );
      const members =
        isRecord(read.body) && Array.isArray(read.body.members)
          ? read.body.members.filter(isRecord)
          : [];
      return (
        members.find(({ personId }) => personId === member.personId)?.role ??
        null
      );
    };
    const press = async (person: Member, role: string) => {
      const pressed = await operate(fixture, person, "member.role_set", {
        personId: baker.personId,
        role,
      });
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(202);
      expect(pressed.body).toMatchObject({
        decision: { level: 4, needsSignIn: true },
      });
      const { decision } = pressed.body as {
        decision: { decisionId: string; digest: string };
      };
      return { id: decision.decisionId, digest: decision.digest };
    };
    const allow = (
      person: Pick<Member, "session">,
      card: { id: string; digest: string },
      proof: Record<string, unknown>,
    ) =>
      send(
        `${controlBase(organisationId)}/operation-decisions/${card.id}/allow`,
        person.session,
        "POST",
        { digest: card.digest, ...proof },
      );

    const early = await SoftwarePasskey.make();
    expect((await readPasskeyList(admin)).setUp).toBeNull();
    const promotion = await press(admin, "admin");
    expect(await roleOf(baker)).toBe("operator");
    expect(
      await askToSignIn(organisationId, admin, promotion.id),
    ).toMatchObject({ status: 200, passkey: null });
    const withoutProof = await decideOperation(
      fixture,
      admin,
      promotion,
      "allow",
    );
    expect(withoutProof).toMatchObject({
      status: 401,
      body: { error: "approval_step_up_required" },
    });
    expect(await roleOf(baker)).toBe("operator");

    const back = await signInAgainWithGoogle(
      admin,
      { subject: admin.identity.subject, email: admin.identity.email },
      { purpose: "passkey" },
    );
    const offered = (await readPasskeyList(back)).setUp;
    if (offered === null) throw new Error("No passkey can be added");
    const added = await registerPasskey(back, early, "iPhone");
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const secondUse = await send(
      `${PUBLIC_ORIGIN}/v1/control/passkeys`,
      back.session,
      "POST",
      await (await SoftwarePasskey.make()).create(offered, "Copy"),
    );
    expect(secondUse).toMatchObject({
      status: 401,
      body: { error: "passkey_sign_in_required" },
    });
    const listed = await readPasskeyList(back);
    expect(listed).toMatchObject({
      passkeys: [
        { credentialId: early.credentialId, name: "iPhone", lastUsedAt: null },
      ],
      setUp: null,
    });

    const asked = await askToSignIn(organisationId, back, promotion.id);
    if (asked.passkey === null) throw new Error("No passkey request");
    const request = asked.passkey;
    const stranger = await SoftwarePasskey.make();
    const ofOwner = await passkeyOf(owner);
    const wrongProofs = {
      "another web address": await early.sign(request, {
        origin: "https://pantry.example.test",
      }),
      "another relying party": await early.sign(request, {
        relyingPartyId: "example.test",
      }),
      "no check of the person": await early.sign(request, {
        flags: USER_PRESENT_ONLY,
      }),
      "an unknown passkey": await stranger.sign(request),
      "the passkey of another person": await ofOwner.sign(request),
      "another challenge": await early.sign({
        ...request,
        challenge: offered.challenge,
      }),
      "a changed signature": {
        ...(await early.sign(request)),
        signature: (await early.sign(request)).signature,
      },
      "no passkey at all": "yes",
    };
    const refused: Record<string, number> = {};
    for (const [name, passkey] of Object.entries(wrongProofs)) {
      const answer = await allow(back, promotion, { passkey });
      refused[name] = answer.status;
      expect(answer, name).toMatchObject({
        status: 401,
        body: { error: "approval_step_up_required" },
      });
    }
    const spoken = await allow(back, promotion, { phrase: true });
    expect(spoken.status).not.toBe(200);
    expect(await roleOf(baker)).toBe("operator");

    const other = await press(admin, "viewer");
    const signed = await early.sign(request);
    expect((await allow(back, other, { passkey: signed })).status).toBe(401);
    expect(await roleOf(baker)).toBe("operator");

    const fresh = await askToSignIn(organisationId, back, promotion.id);
    if (fresh.passkey === null) throw new Error("No passkey request");
    const tap = await early.sign(fresh.passkey);
    const promoted = await allow(back, promotion, { passkey: tap });
    expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
    expect(promoted.body).toMatchObject({
      outcome: { role: "admin", before: "operator" },
      said: { en: "The role is Admin now." },
    });
    expect(await roleOf(baker)).toBe("admin");
    const replay = await allow(back, promotion, { passkey: tap });
    expect(replay.status).toBe(409);
    expect((await allow(back, other, { passkey: tap })).status).toBe(401);
    expect(await roleOf(baker)).toBe("admin");
    expect((await readPasskeyList(back)).passkeys[0]?.lastUsedAt).toEqual(
      expect.any(Number),
    );
    expect((await askToSignIn(organisationId, owner, other.id)).status).toBe(
      409,
    );
    const late = await askToSignIn(organisationId, back, other.id);
    if (late.passkey === null) throw new Error("No passkey request");
    const stale = await allow(back, other, {
      passkey: await early.sign(late.passkey),
    });
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    expect(await roleOf(baker)).toBe("admin");
    const [renewed] = await waitingOperations(fixture, admin);
    expect(renewed).toMatchObject({
      operation: "member.role_set",
      level: 4,
      facts: [
        { label: { en: "Person" } },
        { before: { en: "Admin" }, after: { en: "Viewer" } },
      ],
    });
    if (renewed === undefined) throw new Error("No card with the new values");
    expect(
      (await decideOperation(fixture, admin, renewed, "refuse")).status,
    ).toBe(200);

    const journey = installScriptedModel({
      REMOVEBAKER: {
        tool: "member_remove",
        args: { personId: baker.personId },
        ask: [CAPABILITY_KEYS.organisationMemberManage],
      },
      REMOVEVIEWER: {
        tool: "member_remove",
        args: { personId: viewer.personId },
        ask: [CAPABILITY_KEYS.organisationMemberManage],
      },
    });
    const chat = await scriptedChat(fixture, admin, "REMOVEBAKER");
    expect(toolValue(lastScriptedOutput(journey, "REMOVEBAKER"))).toMatchObject(
      {
        kind: "operation_staged",
        operation: "member.remove",
      },
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    const [card, ...more] = await waitingOperations(fixture, admin);
    expect(more).toEqual([]);
    expect(card).toMatchObject({
      operation: "member.remove",
      level: 4,
      facts: [
        { label: { en: "Person" }, after: "sign-in-baker", written: true },
        {
          label: { en: "Access to the shop" },
          before: { en: "Admin" },
          after: { en: "None" },
        },
      ],
    });
    if (card === undefined) throw new Error("No card for the removal");
    expect((await decideOperation(fixture, admin, card, "allow")).status).toBe(
      401,
    );
    expect(
      (await decideOperation(fixture, owner, card, "allow")).status,
    ).not.toBe(200);
    expect(await roleOf(baker)).toBe("admin");
    const removed = await allowWithPasskey(organisationId, admin, card);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(await roleOf(baker)).toBeNull();
    await agentKnowsTheEnd(admin, chat);

    await scriptedChat(fixture, admin, "REMOVEVIEWER");
    const [second] = await waitingOperations(fixture, admin);
    if (second === undefined) throw new Error("No card for the second removal");
    const google = await signInAgainWithGoogle(
      admin,
      { subject: admin.identity.subject, email: admin.identity.email },
      { purpose: "approval", organisation: organisationId, action: second.id },
    );
    const headers = commerceHeaders(google.session);
    headers.set("idempotency-key", crypto.randomUUID());
    headers.set(
      "cookie",
      `${headers.get("cookie")}; ${APPROVAL_GRANT_COOKIE}=${google.approvalGrant}`,
    );
    const withGoogle = await exports.default.fetch(
      `${controlBase(organisationId)}/operation-decisions/${second.id}/allow`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ digest: second.digest }),
      },
    );
    expect(withGoogle.status, await withGoogle.clone().text()).toBe(200);
    expect(await roleOf(viewer)).toBeNull();

    const gone = await send(
      `${PUBLIC_ORIGIN}/v1/control/passkeys/${early.credentialId}`,
      back.session,
      "DELETE",
      {},
    );
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(
      (await readPasskeyList(back)).passkeys.map(
        ({ credentialId }) => credentialId,
      ),
    ).not.toContain(early.credentialId);
    expect((await readPasskeyList(owner)).passkeys).toHaveLength(1);

    await writeArtifact("strong-sign-in/passkey.json", {
      withoutProof: withoutProof.status,
      refused,
      spoken: spoken.status,
      promoted: promoted.body,
      replay: replay.status,
      removalCard: card,
      removed: removed.body,
      removedWithGoogle: withGoogle.status,
      owner: await roleOf(owner),
    });
  },
);
