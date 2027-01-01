import kitchen from "../plan-81/kitchen-worker";
import { CAPABILITY_KEYS } from "../../foundation/authority/authorization/capability-catalogue";
import { bakeLevelSet } from "../../areas/kitchen/server/operations/bakes";
import { createAccessGrant } from "../../foundation/authority/data/access-grants";
import type { Env } from "../../foundation/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "../../foundation/kernel/ids";
import { OrganisationExecutionScope } from "../../foundation/tenancy/organisation-execution-scope";
import { runOperation } from "../../foundation/operations/gate";
import { parseVoiceVocabulary } from "../../packages/control-api/src/voice";

export {
  OrganisationDO,
  SessionDO,
  CaseDO,
  ConnectorDO,
  CodeModePlatformGovernorActor,
} from "../plan-81/kitchen-worker";

const SHOP_TERMS = ["Kouign-amann", "Financier", "Canelé"];

const FIXTURE_WORKERS_AI: NonNullable<Env["AI"]> = {
  async run(_model, inputs) {
    const response = await fetch("https://shop-voice-fixture.internal/ai", {
      method: "POST",
      body: JSON.stringify({
        audioBase64Length: inputs.audio.length,
        language: inputs.language,
      }),
    });
    return (await response.json()) as Readonly<{ text?: unknown }>;
  },
};

async function allowProposals(
  env: Env,
  seeded: Readonly<{ organisationId: OrganisationId }>,
) {
  const granted = await createAccessGrant({
    db: env.DB,
    organisationId: seeded.organisationId,
    grantId: "grant_voice_proposals",
    subject: { kind: "organisation_role", role: "owner" },
    target: {
      kind: "platform_capability",
      capabilityId: CAPABILITY_KEYS.commerceMenuDraftEdit,
      capabilityVersion: 1,
    },
    provenance: {
      kind: "baseline",
      profile: "read_and_propose",
      profileVersion: 1,
      materializationReceiptId: "shop-voice-journey",
    },
    now: Date.now(),
  });
  if (!granted.ok) throw new Error(granted.error.code);
  return seeded;
}

async function recordActivation(
  env: Env,
  seeded: Readonly<{ organisationId: OrganisationId }>,
) {
  const now = Date.now();
  const attemptId = "shop-voice-activation";
  const hash = "shop-voice-journey";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO organisation_activation_attempt
         (activation_attempt_id, organisation_id, readiness_version, readiness_hash,
          status, started_at, updated_at, completed_at)
       VALUES (?, ?, 1, ?, 'completed', ?, ?, ?)`,
    ).bind(attemptId, seeded.organisationId, hash, now, now, now),
    env.DB.prepare(
      `INSERT INTO organisation_activation_receipt
         (activation_receipt_id, activation_attempt_id, organisation_id, readiness_hash,
          policy_snapshot_id, cue_snapshot_id, capability_profile, activated_at)
       VALUES ('plan81-browser', ?, ?, ?, ?, ?, 'read_and_propose', ?)`,
    ).bind(attemptId, seeded.organisationId, hash, hash, hash, now),
  ]);
  return seeded;
}

async function askForBakeLevel(
  env: Env,
  inventoryItemId: string,
  levelPieces: number,
) {
  const organisation = await env.DB.prepare(
    "SELECT organisation_id FROM organisation_activation_receipt",
  ).first<{ organisation_id: string }>();
  const organisationId = parseOrganisationId(
    organisation?.organisation_id ?? "",
  );
  const scope = organisationId.ok
    ? await OrganisationExecutionScope.resolve(env, organisationId.value)
    : null;
  if (scope === null || !scope.ok) throw new Error("No organisation");
  const answer = await runOperation({
    operation: bakeLevelSet,
    value: {
      inventoryItemId,
      levelPieces,
      productName: null,
      piecesPerGroup: null,
      baker: null,
      decideBy: null,
      limit: null,
      day: null,
      expectedRevision: null,
    },
    actor: { kind: "workflow", workflowId: "shop-voice-bake-plan" },
    context: {
      env,
      scope: scope.value,
      key: crypto.randomUUID(),
      now: Date.now(),
      guard: (call) => call,
    },
    readerKey: "workflow:shop-voice-bake-plan",
    turn: null,
    flow: null,
  });
  if (answer.kind !== "staged") throw new Error(JSON.stringify(answer));
  return { decisionId: answer.decisionId };
}

export default {
  queue: kitchen.queue,
  async fetch(
    request: Request,
    env: Env,
    context: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/test/dns" || url.pathname === "/test/state")
      return fetch("https://shop-voice-fixture.internal/dns");
    if (url.pathname === "/test/bake-level" && request.method === "POST")
      return Response.json(
        await askForBakeLevel(
          env,
          url.searchParams.get("item") ?? "",
          Number(url.searchParams.get("pieces")),
        ),
      );
    const response = await kitchen.fetch(
      request,
      { ...env, AI: FIXTURE_WORKERS_AI },
      context,
    );
    if (url.pathname === "/test/setup" && response.ok)
      return Response.json(
        await allowProposals(
          env,
          await recordActivation(env, await response.json()),
        ),
      );
    const readsVocabulary =
      url.pathname === "/v1/voice-macs/vocabulary" ||
      /^\/v1\/control\/organisations\/[^/]+\/voice\/vocabulary$/u.test(
        url.pathname,
      );
    return readsVocabulary ? withShopTerms(response) : response;
  },
};

async function withShopTerms(response: Response): Promise<Response> {
  if (response.status === 503) return Response.json({ terms: SHOP_TERMS });
  if (!response.ok) return response;
  const read = parseVoiceVocabulary(await response.json());
  if (read === null) throw new Error("The vocabulary answer is not valid.");
  return Response.json({
    terms: [
      ...read.terms.filter((term) => !SHOP_TERMS.includes(term)),
      ...SHOP_TERMS,
    ],
  });
}
