import { env, exports } from "cloudflare:workers";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import { compileLatte } from "@kiji-kinetics/production-simulation/recipes/bakery/latte";
import {
  NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
  nativeOperationSummaryKey,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import {
  authoredId,
  parseSha256Hex,
} from "@kiji-kinetics/production-simulation";
import { SLACK_PERMISSION_RESUME_TEXT } from "@kiji-kinetics/surface-slack/server/actors/connector-slack-case-work";
import {
  issueControlSession,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import { isRecord } from "@kiji-kinetics/std";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { fixtureDatabase } from "./organisation-database";
import { revokeGrant } from "./access-route-support";
import { lastCalledTool } from "./chat-permission-support";
import { commerceHeaders } from "./commerce-support";
import { network } from "./network";
import {
  allowAsPortal,
  givePortalHandles,
  readRequest,
  requestIdIn,
} from "./permission-request-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  ROOT_TS,
  USER_ID,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  postMention,
  requireLastToolOutput,
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    kitchenScheduleSlack?: Record<string, unknown>;
  }
}

/**
 * Refactor 16, step 10 (F26): the agent runs a Kitchen schedule from Slack with
 * no open browser page.
 *
 * 1. A viewer in Slack is refused with no turn and no schedule run, and a
 *    non-operator POST to /bakery/physics-summaries is refused.
 * 2. An operator asks "Can we make 60 financiers by 9:00?" with no grant: the
 *    agent asks for `kitchen.schedule.run` via request_permission.
 * 3. Owner allows the permission: the continued Slack turn runs the 60-financier
 *    schedule with no stored physics summary. All 8 native robot tasks fall back
 *    to declared duration and are marked `not_verified`.
 * 4. Owner posts a verified Step 4 physics summary to /bakery/physics-summaries
 *    (immutable single write; repeat reports existing: 1). The next Slack run
 *    reuses that summary so all 8 native tasks are verified with the stored
 *    duration.
 * 5. Owner applies a Plan 84 workflow (`latte-step-10`), and Slack runs it
 *    headlessly by workflowId.
 * 6. Revoking the `kitchen.schedule.run` grant removes `kitchen_schedule_run`
 *    from the next turn's offered tools.
 */
it(
  "runs Kitchen schedules from Slack with no open browser, marks unverified native tasks, reuses stored physics summaries, and enforces permissions",
  { timeout: 240_000 },
  kitchenScheduleSlackJourney,
);

const PINNED_COLD_CELL_MODEL_HASH =
  "ef16fb82abdb1d3728a712fdf1828c6f00b2fc5852bbacb63ee0f10726dab34a";
const WORKFLOW_ID = "latte-step-10";
const QUESTION_FIRST = "Can we make 60 financiers by 9:00?";
const QUESTION_VERIFIED =
  "Re-check 60 financiers with the recorded robot timing for a 4-hour window.";
const QUESTION_WORKFLOW = `Run the applied ${WORKFLOW_ID} workflow for a 10-minute deadline.`;
const QUESTION_REVOKED = "Check 60 financiers again after revocation.";

type Recorded = {
  readonly requests: Record<string, unknown>[];
  readonly offeredByTurn: string[][];
  readonly toolOutputs: Record<string, unknown>[];
  turns: number;
};

async function kitchenScheduleSlackJourney({
  task,
}: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  const owner = fixture.ownerSession;
  await givePortalHandles(ORGANISATION_ID);
  await activateOrganisation();

  const recorded: Recorded = {
    requests: [],
    offeredByTurn: [],
    toolOutputs: [],
    turns: 0,
  };
  const slack = slackSimulator();
  const ephemeralRefusals: Record<string, unknown>[] = [];
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, recorded),
    ),
    http.post(
      "https://slack.com/api/chat.postEphemeral",
      async ({ request }) => {
        const payload: unknown = await request.json();
        if (isRecord(payload)) ephemeralRefusals.push(payload);
        return HttpResponse.json({ ok: true, message_ts: "1787600001.000002" });
      },
    ),
    http.get("https://slack.com/api/conversations.info", () =>
      HttpResponse.json({
        ok: true,
        channel: { id: CHANNEL_ID, is_private: true, is_ext_shared: false },
      }),
    ),
    http.get("https://slack.com/api/conversations.members", () =>
      HttpResponse.json({ ok: true, members: [USER_ID, "U0PANTRY"] }),
    ),
    slack.handler,
  );

  // 1a. A viewer in Slack is refused with no turn and no simulation.
  await setSlackActorRole("viewer");
  const viewerMentionResponse = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId: "Ev_KITCHEN_SCHED_VIEWER",
        messageTs: "1787600001.000001",
        threadTs: "1787600001.000001",
        text: `<@U0PANTRY> ${QUESTION_FIRST}`,
      }),
    ),
  );
  const viewerMentionBody: unknown = await viewerMentionResponse.json();
  expect(viewerMentionResponse.status).toBe(200);
  expect(viewerMentionBody).toMatchObject({ durableMode: "rejected" });
  await expect
    .poll(() => ephemeralRefusals.length, { timeout: 15_000 })
    .toBe(1);
  expect(recorded.requests).toHaveLength(0);

  // 1b. A viewer cannot POST physics summaries (fail-closed 404).
  const viewerUserId = parseUserId("user_ddea8ec2-b424-5505-a2f4-8f66b89b13ab");
  if (!viewerUserId.ok) throw new Error("Viewer user id invalid");
  const viewerSession = await issueControlSession({
    db: env.DB,
    userId: viewerUserId.value,
    now: Date.now(),
    ttlMs: 3_600_000,
  });
  const viewerUpload = await postPhysicsSummaries(viewerSession, []);
  expect(viewerUpload.status).toBe(404);

  // Restore operator role for the Slack user.
  await setSlackActorRole("operator");

  // 2. Operator asks in Slack with no open browser and no capability grant.
  await postMention("Ev_KITCHEN_SCHED_ASK", ROOT_TS, QUESTION_FIRST);
  await expect.poll(slack.visibleMessageCount, { timeout: 30_000 }).toBe(2);
  expect(recorded.offeredByTurn[0]).not.toContain("kitchen_schedule_run");
  expect(slack.messages[0]?.text).toContain(
    "Sous Chef needs permission to run a Kitchen schedule",
  );
  const requestId = requestIdIn(slack.messages);
  const permissionRequest = await readRequest(
    ORGANISATION_ID,
    owner,
    requestId,
  );
  expect(permissionRequest).toMatchObject({ requesterRole: "operator" });

  // 3. Owner allows the grant; the continued Slack turn runs with empty summary store.
  const allowed = await allowAsPortal(ORGANISATION_ID, owner, requestId);
  expect(allowed.status, await allowed.clone().text()).toBe(200);
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(3);
  expect(slack.messages[2]?.text).toContain(
    "Schedule finished with status completed",
  );

  const unverifiedOutput = recorded.toolOutputs[0];
  expect(unverifiedOutput).toBeDefined();
  expect(unverifiedOutput).toMatchObject({
    status: "completed",
    deadlineSeconds: 10_800,
    meetsDeadline: false,
    verification: {
      allNativeTasksVerified: false,
      verifiedNativeTasks: 0,
      unverifiedNativeTasks: 8,
    },
  });
  const packedUnverified = outputsOf(unverifiedOutput).find(
    (entry) => entry.destination === "packed-pieces",
  );
  expect(packedUnverified?.amount).toBe(63);
  const notVerifiedTasks = notVerifiedOf(unverifiedOutput);
  expect(notVerifiedTasks).toHaveLength(8);
  expect(notVerifiedTasks[0]).toMatchObject({
    cellId: "cold-rack-cell",
    skill: "rack-transfer",
    status: "not_verified",
    reason: "no_stored_physics_summary",
    assumedDurationSeconds: 10,
  });
  const unverifiedCompletedAt = Number(unverifiedOutput?.completedAtSeconds);
  expect(unverifiedCompletedAt).toBeGreaterThan(10_800);

  // 4. Owner stores a verified Step 4 physics summary (12.5 s = 6250 steps) via control route.
  const modelHash = parseSha256Hex(PINNED_COLD_CELL_MODEL_HASH);
  const controllerSourceHash = parseSha256Hex(
    PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
  );
  if (!modelHash.ok || !controllerSourceHash.ok) {
    throw new Error("Pinned hashes invalid");
  }
  const summaryKey = await nativeOperationSummaryKey({
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: authoredId("skill", "rack-transfer"),
    parameters: modelHash.value,
  });
  expect(notVerifiedTasks[0]?.summaryKey).toBe(summaryKey);

  const summaryPayload = {
    schemaVersion: NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
    key: summaryKey,
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: "rack-transfer",
    parameters: modelHash.value,
    steps: 6250,
    durationMicroseconds: 12_500_000,
    events: [
      { kind: "pickup", step: 2100 },
      { kind: "placement", step: 6250 },
    ],
    outcome: { kind: "completed", measurements: [] },
    sourceCheckpointDigest: "b".repeat(64),
    recordedAt: 1_764_300_000_000,
  };
  const firstUpload = await postPhysicsSummaries(owner, [summaryPayload]);
  expect(firstUpload.status, JSON.stringify(firstUpload.body)).toBe(200);
  expect(firstUpload.body).toEqual({ stored: 1, existing: 0 });
  // Second upload of the same summary writes nothing new.
  const repeatUpload = await postPhysicsSummaries(owner, [summaryPayload]);
  expect(repeatUpload.status).toBe(200);
  expect(repeatUpload.body).toEqual({ stored: 0, existing: 1 });

  // Operator asks again in the same Slack thread -> verified summary hit.
  await postMention(
    "Ev_KITCHEN_SCHED_VERIFIED",
    "1787600010.000001",
    QUESTION_VERIFIED,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(4);
  expect(slack.messages[3]?.text).toContain(
    "Schedule finished with status completed",
  );

  const verifiedOutput = recorded.toolOutputs[1];
  expect(verifiedOutput).toMatchObject({
    status: "completed",
    deadlineSeconds: 21_600,
    meetsDeadline: true,
    verification: {
      allNativeTasksVerified: true,
      verifiedNativeTasks: 8,
      unverifiedNativeTasks: 0,
      notVerifiedTasks: [],
      verifiedSummaryKeys: [summaryKey],
    },
  });
  const verifiedCompletedAt = Number(verifiedOutput?.completedAtSeconds);
  expect(verifiedCompletedAt).toBeGreaterThan(unverifiedCompletedAt);

  // 5. Apply a Plan 84 workflow and run it headlessly from Slack by workflowId.
  const latteScenario = await compileLatte({ revision: 1, milkG: 180 });
  const latteDoc = importScenario(latteScenario, {
    title: "Latte Step 10",
    recipe: "latte",
  });
  const applyResponse = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/bakery/workflows/${WORKFLOW_ID}/apply`,
    {
      method: "POST",
      headers: commerceHeaders(owner),
      body: JSON.stringify({ document: latteDoc, baseDigest: null }),
    },
  );
  expect(applyResponse.status, await applyResponse.clone().text()).toBe(200);

  await postMention(
    "Ev_KITCHEN_SCHED_WORKFLOW",
    "1787600020.000001",
    QUESTION_WORKFLOW,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(5);
  expect(slack.messages[4]?.text).toContain(
    "Schedule finished with status completed",
  );

  const workflowOutput = recorded.toolOutputs[2];
  expect(workflowOutput).toMatchObject({
    source: {
      kind: "workflow",
      workflowId: WORKFLOW_ID,
      revision: 1,
    },
    status: "completed",
    deadlineSeconds: 600,
    meetsDeadline: true,
    verification: {
      allNativeTasksVerified: true,
      verifiedNativeTasks: 0,
      unverifiedNativeTasks: 0,
    },
  });

  // 6. Revoke the kitchen.schedule.run grant via Access API -> tool is no longer offered.
  await revokeGrant(
    ORGANISATION_ID,
    owner,
    "kitchen.schedule.run",
    "organisation_role",
  );
  await postMention(
    "Ev_KITCHEN_SCHED_REVOKED",
    "1787600030.000001",
    QUESTION_REVOKED,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(6);
  expect(recorded.offeredByTurn.at(-1)).not.toContain("kitchen_schedule_run");

  task.meta.kitchenScheduleSlack = {
    summaryKey,
    unverifiedCompletedAt,
    verifiedCompletedAt,
    workflowCompletedAt: workflowOutput?.completedAtSeconds,
    modelRequests: recorded.requests.length,
    slackMessages: slack.messages.length,
  };
}

async function replyToModel(
  recorded: Recorded,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  recorded.requests.push(body);
  const offered = offeredToolNames(body);
  const id = `kitchen_sched_${String(recorded.requests.length)}`;
  const called = lastCalledTool(body);

  if (called === null) {
    recorded.turns += 1;
    recorded.offeredByTurn.push([...offered]);
    if (recorded.turns === 1) {
      expect(offered).toContain("request_permission");
      return openRouterToolCall(
        "request_permission",
        {
          capabilityIds: ["kitchen.schedule.run"],
          entityTypeReads: [],
        },
        `call_${id}`,
      );
    }
    if (recorded.turns === 2) {
      expect(JSON.stringify(body.messages)).toContain(
        SLACK_PERMISSION_RESUME_TEXT,
      );
      return runOrSearch(offered, id, {
        workflowId: null,
        preset: "financier",
        pieces: 60,
        deadlineSeconds: 10_800,
        horizonSeconds: null,
        includeNativeCell: true,
      });
    }
    if (recorded.turns === 3) {
      return runOrSearch(offered, id, {
        workflowId: null,
        preset: "financier",
        pieces: 60,
        deadlineSeconds: 21_600,
        horizonSeconds: null,
        includeNativeCell: true,
      });
    }
    if (recorded.turns === 4) {
      return runOrSearch(offered, id, {
        workflowId: WORKFLOW_ID,
        preset: null,
        pieces: null,
        deadlineSeconds: 600,
        horizonSeconds: null,
        includeNativeCell: null,
      });
    }
    // Turn 5: after revocation, kitchen_schedule_run is no longer offered.
    return openRouterText(
      "I no longer have permission to run Kitchen schedules.",
      id,
    );
  }

  const output = requireLastToolOutput(body);
  switch (called) {
    case "request_permission":
      expect(output).toContain("permission_requested");
      return openRouterText(
        "I asked an owner for permission to run Kitchen schedules.",
        id,
      );
    case "tool_search":
      if (recorded.turns === 2) {
        return openRouterToolCall(
          "kitchen_schedule_run",
          {
            workflowId: null,
            preset: "financier",
            pieces: 60,
            deadlineSeconds: 10_800,
            horizonSeconds: null,
            includeNativeCell: true,
          },
          `call_${id}`,
        );
      }
      if (recorded.turns === 3) {
        return openRouterToolCall(
          "kitchen_schedule_run",
          {
            workflowId: null,
            preset: "financier",
            pieces: 60,
            deadlineSeconds: 21_600,
            horizonSeconds: null,
            includeNativeCell: true,
          },
          `call_${id}`,
        );
      }
      return openRouterToolCall(
        "kitchen_schedule_run",
        {
          workflowId: WORKFLOW_ID,
          preset: null,
          pieces: null,
          deadlineSeconds: 600,
          horizonSeconds: null,
          includeNativeCell: null,
        },
        `call_${id}`,
      );
    case "kitchen_schedule_run": {
      const parsed = toolValue(output);
      recorded.toolOutputs.push(parsed);
      return openRouterText(
        `Schedule finished with status ${String(parsed.status)} in ${String(parsed.completedAtSeconds)} s.`,
        id,
      );
    }
    default:
      throw new Error(`Unexpected tool ${called}`);
  }
}

function runOrSearch(
  offered: readonly string[],
  id: string,
  args: Record<string, unknown>,
): Response {
  return offered.includes("kitchen_schedule_run")
    ? openRouterToolCall("kitchen_schedule_run", args, `call_${id}`)
    : openRouterToolCall(
        "tool_search",
        { query: "kitchen_schedule_run" },
        `call_${id}`,
      );
}

async function activateOrganisation(): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_kitchen_sched', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
}

async function setSlackActorRole(role: "operator" | "viewer"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      `UPDATE service_role_grant SET role = ?
       WHERE organisation_id = ? AND person_id = 'person_e2e-slack-actor'`,
    )
    .bind(role, ORGANISATION_ID)
    .run();
}

async function postPhysicsSummaries(
  session: IssuedControlSession,
  summaries: readonly unknown[],
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/bakery/physics-summaries`,
    {
      method: "POST",
      headers: commerceHeaders(session),
      body: JSON.stringify({ summaries }),
    },
  );
  return { status: response.status, body: await response.json() };
}

function toolValue(raw: string): Record<string, unknown> {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  const parsed: unknown = JSON.parse(message.output);
  if (!isRecord(parsed)) throw new Error("Expected object tool output");
  return parsed;
}

function outputsOf(
  output: Record<string, unknown> | undefined,
): readonly Record<string, unknown>[] {
  if (output === undefined || !Array.isArray(output.outputs)) return [];
  return output.outputs.filter(isRecord);
}

function notVerifiedOf(
  output: Record<string, unknown> | undefined,
): readonly Record<string, unknown>[] {
  if (
    output === undefined ||
    !isRecord(output.verification) ||
    !Array.isArray(output.verification.notVerifiedTasks)
  )
    return [];
  return output.verification.notVerifiedTasks.filter(isRecord);
}
