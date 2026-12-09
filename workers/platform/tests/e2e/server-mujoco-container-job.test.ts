import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { workcellModelHash } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  parseKitchenSimulationJobListResponse,
  parseKitchenSimulationJobRecordingResponse,
  parseKitchenSimulationJobResponse,
  type KitchenSimulationJob,
  type KitchenSimulationQuota,
} from "@kiji-kinetics/kitchen-control-api";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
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
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import { revokeGrant } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { lastCalledTool } from "./chat-permission-support";
import { controlBase, send } from "./device-fleet-support";
import {
  activateOrganisation,
  postPhysicsSummaries,
  setSlackActorRole,
  toolValue,
} from "./kitchen-slack-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  allowAsPortal,
  givePortalHandles,
  requestIdIn,
} from "./permission-request-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  ROOT_TS,
  SLACK_ACTOR_USER_ID,
  USER_ID,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  postMention,
  requireLastToolOutput,
  slackSimulator,
} from "./slack-journey-support";

/**
 * Plan 107, Phase 4: server MuJoCo jobs of the Kitchen simulation. The job
 * program is the real one: `services/bakery-simulation/server.mjs` with the
 * native runner (`tests/simulation-container-adapters.ts`).
 *
 * 1. A viewer cannot start a job, and a schedule with no robot cell is
 *    refused. A browser reports a physics summary, and the schedule run of
 *    the agent in Slack counts its steps as reported by a browser.
 * 2. Without the grant the agent has no `kitchen_physics_verify`: it asks for
 *    `kitchen.physics.run`. With the grant it starts a job from Slack, with no
 *    open page. The job runs in more than one chunk, and a member reads its
 *    progress between two chunks. A second job is refused while it runs.
 * 3. The finished job replaces the browser's summary: the agent reads the
 *    job, and its next schedule run counts the steps as verified on the
 *    server, with the measured time. The recording of the job is stored,
 *    and an operator saves it as a saved run.
 * 4. A job from the control API is cancelled while it runs: its container is
 *    destroyed, and its reserved seconds leave the meter.
 * 5. A container that crashes makes no progress. When the lease ends, the
 *    next read expires the job, and a new job starts in its place.
 * 6. At the monthly limit a submit gets 429.
 * 7. After the grant is revoked the agent has no tool. No job Actor keeps an
 *    alarm or a stored row.
 */
it(
  "runs server MuJoCo jobs from Slack and the control API: chunks, verified summaries, cancel, lease expiry and the monthly limit",
  { timeout: 480_000 },
  serverMujocoContainerJobJourney,
);

const PIECES = 40;
const LOADS = 6;
const ASK = "Check 40 financiers and verify the robot steps on the server.";
const SUBMIT = "Start the server verification of 40 financiers.";
const STATUS = "How is the server verification?";
const RECHECK = "Check 40 financiers again with the server timing.";
const REACH =
  "Check that the robot reaches the oven and the rack on our floor.";
const AFTER_REVOKE = "Verify 40 financiers on the server once more.";
const REACH_LAYOUT = "reach-floor";

/**
 * A floor with a robot cell turned a quarter, a table, a cooling rack, an
 * oven and a storage column. `change` moves the table or the rack away
 * from the arm, or takes the robot cell away.
 */
function reachFloor(
  layoutId: string,
  change: Readonly<{ tableZ?: number; rackX?: number; robot?: boolean }> = {},
) {
  const { tableZ = -0.2, rackX = 2.75, robot: withRobot = true } = change;
  const item = (
    instanceId: string,
    modelId: string,
    x: number,
    z: number,
    halfWidth: number,
    halfDepth: number,
  ) => ({
    instanceId,
    modelId,
    label: instanceId,
    x,
    z,
    rotY: Math.PI / 2,
    halfWidth,
    halfDepth,
    handoffOffset: [0, 0],
    capacity: 1,
    ratedKw: 0,
  });
  return {
    schema: "floor_layout.v1",
    layoutId,
    locationId: "location_cafe",
    title: `Floor ${layoutId}`,
    templateRoomId: null,
    widthMeters: 8,
    depthMeters: 6,
    ceilingHeightMeters: 2.8,
    polygon: null,
    zones: [],
    walls: [],
    doors: [],
    windows: [],
    equipment: [
      ...(withRobot ? [item("arm", "robot-cell", 2, 1, 0.2, 0.2)] : []),
      item("prep-table", "stage", 2.25, tableZ, 0.32, 0.26),
      item("cooling-rack", "station-cooling-rack", rackX, 0.05, 0.34, 0.24),
      item("deck-oven", "station-oven", 1.5, -0.2, 0.45, 0.45),
      item("storage-column", "storage-column", 1.9, 0.4, 0.1, 0.1),
    ],
  };
}

type Recorded = {
  readonly offeredByTurn: string[][];
  readonly outputs: Record<string, Record<string, unknown>[]>;
  turns: number;
  jobId: string | null;
};

type JobAnswer = Readonly<{
  status: number;
  job: KitchenSimulationJob | null;
  quota: KitchenSimulationQuota | null;
  error: string | null;
}>;

function jobAnswer(response: { status: number; body: unknown }): JobAnswer {
  const parsed = parseKitchenSimulationJobResponse(response.body);
  return {
    status: response.status,
    job: parsed?.job ?? null,
    quota: parsed?.quota ?? null,
    error:
      isRecord(response.body) && typeof response.body.error === "string"
        ? response.body.error
        : null,
  };
}

const jobsUrl = `${controlBase(ORGANISATION_ID)}/kitchen/simulation-jobs`;

async function readJob(
  session: IssuedControlSession,
  jobId: string,
): Promise<JobAnswer> {
  return jobAnswer(await send(`${jobsUrl}/${jobId}`, session, "GET"));
}

async function submitJob(
  session: IssuedControlSession,
  target: Record<string, unknown>,
): Promise<JobAnswer> {
  return jobAnswer(await send(jobsUrl, session, "POST", { target }));
}

/** Reads the job until `done` holds, and keeps each state that it saw. */
async function follow(
  session: IssuedControlSession,
  jobId: string,
  done: (job: KitchenSimulationJob) => boolean,
): Promise<KitchenSimulationJob[]> {
  const seen: KitchenSimulationJob[] = [];
  await expect
    .poll(
      async () => {
        const { job } = await readJob(session, jobId);
        if (job === null) return false;
        const last = seen.at(-1);
        if (
          last === undefined ||
          last.state !== job.state ||
          last.chunks !== job.chunks
        )
          seen.push(job);
        return done(job);
      },
      { timeout: 120_000, interval: 150 },
    )
    .toBe(true);
  return seen;
}

async function containerLog(): Promise<
  readonly Readonly<{ event: string; name: string }>[]
> {
  const response = await env.SIMULATION_CONTAINER_ADAPTERS.fetch(
    "http://adapters/log/all",
    { method: "POST" },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.log))
    throw new Error("The adapter gave no log");
  return body.log as { event: string; name: string }[];
}

function containerName(jobId: string): string {
  return `simulation_job:${ORGANISATION_ID}:${jobId}`;
}

async function serverMujocoContainerJobJourney(): Promise<void> {
  const fixture = await installSlackActorFixture();
  const owner = fixture.ownerSession;
  await givePortalHandles(ORGANISATION_ID);
  await activateOrganisation();
  const actorUserId = parseUserId(SLACK_ACTOR_USER_ID);
  if (!actorUserId.ok) throw new Error("The Slack person has no user id");
  const actorSession = await issueControlSession({
    db: env.DB,
    userId: actorUserId.value,
    now: Date.now(),
    ttlMs: 3_600_000,
  });

  const recorded: Recorded = {
    offeredByTurn: [],
    outputs: {},
    turns: 0,
    jobId: null,
  };
  const slack = slackSimulator();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, recorded),
    ),
    http.post("https://slack.com/api/chat.postEphemeral", () =>
      HttpResponse.json({ ok: true, message_ts: "1787700001.000002" }),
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

  // 1. A viewer cannot start a job; a schedule with no robot cell has no
  // physics to verify.
  await setSlackActorRole("viewer");
  const viewerSubmit = await submitJob(actorSession, {
    kind: "preset",
    preset: "financier",
    pieces: PIECES,
  });
  expect(viewerSubmit.status).toBe(404);
  expect(viewerSubmit.error).toBe("organisation_role_insufficient");
  await setSlackActorRole("operator");
  const noCell = await submitJob(owner, {
    kind: "preset",
    preset: "latte",
    pieces: null,
  });
  expect(noCell.status).toBe(422);
  expect(noCell.error).toBe("physics_no_native_cell");

  // A browser reported the rack transfer of the FR10 cell: 12.5 s.
  const modelHash = parseSha256Hex(
    await workcellModelHash("fairino-fr10", "separate"),
  );
  const controllerSourceHash = parseSha256Hex(
    PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
  );
  if (!modelHash.ok || !controllerSourceHash.ok)
    throw new Error("The pinned hashes are invalid");
  const summaryKey = await nativeOperationSummaryKey({
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: authoredId("skill", "rack-transfer"),
    parameters: modelHash.value,
  });
  const browserSummary = {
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
  const upload = await postPhysicsSummaries(owner, [browserSummary]);
  expect(upload.body).toEqual({ stored: 1, existing: 0 });

  // 2. The operator asks in Slack. The agent has no tool for server physics
  // and asks for the permissions.
  await postMention("Ev_SERVER_PHYSICS_ASK", ROOT_TS, ASK);
  await expect.poll(slack.visibleMessageCount, { timeout: 30_000 }).toBe(2);
  expect(recorded.offeredByTurn[0]).not.toContain("kitchen_physics_verify");
  const allowed = await allowAsPortal(
    ORGANISATION_ID,
    owner,
    requestIdIn(slack.messages),
  );
  expect(allowed.status, await allowed.clone().text()).toBe(200);
  // The continued turn runs the schedule: a browser reported each step.
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(3);
  const before = recorded.outputs.kitchen_schedule_run?.[0];
  expect(before).toMatchObject({
    status: "completed",
    verification: {
      verifiedNativeTasks: LOADS,
      unverifiedNativeTasks: 0,
      reportedByBrowser: LOADS,
      verifiedOnServer: 0,
      verifiedSummaryKeys: [summaryKey],
    },
  });

  // The agent starts the job from Slack. No page is open.
  await postMention(
    "Ev_SERVER_PHYSICS_SUBMIT",
    "1787700010.000001",
    SUBMIT,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(4);
  const submitted = recorded.outputs.kitchen_physics_verify?.[0];
  expect(submitted).toMatchObject({
    job: {
      target: { kind: "preset", id: "financier" },
      reservedWallSeconds: 300,
    },
    quota: { maxConcurrentJobs: 1, monthlyWallSecondsLimit: 3_600 },
  });
  const slackJobId = String(submitted?.receiptId);
  recorded.jobId = slackJobId;

  // While it waits or runs, a second job is refused with the limit's status.
  const second = await submitJob(owner, {
    kind: "preset",
    preset: "ginger-milk-tea",
    pieces: null,
  });
  expect(second.status).toBe(429);
  expect(second.error).toBe("simulation_job_running");

  // Every member reads the progress. The job takes more than one chunk.
  const slackStates = await follow(
    actorSession,
    slackJobId,
    (job) => job.state === "completed",
  );
  const between = slackStates.filter(
    (job) => job.state === "running" && job.chunks > 0,
  );
  expect(between.length).toBeGreaterThan(1);
  expect(between[0]?.progressSteps).toBeGreaterThan(0);
  expect(between[0]?.progressSteps).toBeLessThan(
    slackStates.at(-1)?.progressSteps ?? 0,
  );
  const finished = slackStates.at(-1);
  expect(finished).toMatchObject({
    state: "completed",
    runStatus: "completed",
    errorCode: null,
    storedSummaries: 1,
  });
  expect(finished?.chunks).toBeGreaterThan(2);
  expect(finished?.usedWallSeconds).toBeGreaterThan(0);

  // 3. The agent reads the job, and the next schedule run counts the steps
  // as verified on the server, with the time that MuJoCo measured.
  await postMention(
    "Ev_SERVER_PHYSICS_STATUS",
    "1787700020.000001",
    STATUS,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(5);
  expect(recorded.outputs.kitchen_physics_verify?.[1]).toMatchObject({
    receiptId: slackJobId,
    job: { state: "completed", storedSummaries: 1 },
  });
  await postMention(
    "Ev_SERVER_PHYSICS_RECHECK",
    "1787700030.000001",
    RECHECK,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(6);
  const after = recorded.outputs.kitchen_schedule_run?.[1];
  expect(after).toMatchObject({
    status: "completed",
    verification: {
      verifiedNativeTasks: LOADS,
      unverifiedNativeTasks: 0,
      reportedByBrowser: 0,
      verifiedOnServer: LOADS,
      verifiedSummaryKeys: [summaryKey],
    },
  });
  // The measured transfer is longer than the 12.5 s of the browser's report.
  expect(Number(after?.completedAtSeconds)).toBeGreaterThan(
    Number(before?.completedAtSeconds),
  );
  // A browser's report does not replace the server's summary.
  const again = await postPhysicsSummaries(owner, [browserSummary]);
  expect(again.body).toEqual({ stored: 0, existing: 1 });

  // The recording of the job: its run document and each artifact by digest.
  const recording = parseKitchenSimulationJobRecordingResponse(
    (await send(`${jobsUrl}/${slackJobId}/recording`, actorSession, "GET"))
      .body,
  );
  const segments = (recording?.artifacts ?? []).filter(
    (artifact) => artifact.role === "recording-segment",
  );
  expect(segments.length).toBeGreaterThan(0);
  const segment = segments[0];
  if (segment === undefined) throw new Error("The job stored no recording");
  const stored = await env.ARCHIVE.get(
    `bakery-sim-jobs-ephemeral/${encodeURIComponent(ORGANISATION_ID)}/${slackJobId}/artifacts/${segment.digest}`,
  );
  expect(await sha256Hex((await stored?.text()) ?? "")).toBe(segment.digest);
  expect(recording?.document).toMatchObject({
    kind: "resumable",
    bundle: { backend: "headless" },
  });

  // The operator saves the run of the job: the saved runs of the shop list it,
  // and a second save finds the same run.
  const runName = "Financier 40, server run";
  const saved = await send(
    `${jobsUrl}/${slackJobId}/save`,
    actorSession,
    "POST",
    {
      name: runName,
    },
  );
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body).toMatchObject({
    created: true,
    snapshot: { name: runName, kind: "persistent-production" },
  });
  const savedAgain = await send(
    `${jobsUrl}/${slackJobId}/save`,
    owner,
    "POST",
    { name: runName },
  );
  expect(savedAgain.body).toMatchObject({ created: false });
  const savedRuns = await send(
    `${controlBase(ORGANISATION_ID)}/bakery/runs`,
    actorSession,
    "GET",
  );
  expect(JSON.stringify(savedRuns.body)).toContain(runName);

  // 3b. The reach check of a saved floor layout (Phase 5). The operator
  // saves a floor with a robot cell, and the agent starts the check: the
  // engine composes the workcell of that floor, and the arm carries a tray
  // to the oven and to the rack.
  const layoutsUrl = `${controlBase(ORGANISATION_ID)}/kitchen/floor-layouts`;
  const saveFloor = async (document: Record<string, unknown>) => {
    const answer = await send(layoutsUrl, actorSession, "POST", {
      document,
      expectedRevision: null,
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  };
  await saveFloor(reachFloor(REACH_LAYOUT));
  await postMention(
    "Ev_SERVER_PHYSICS_REACH",
    "1787700035.000001",
    REACH,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(7);
  const reachSubmit = recorded.outputs.kitchen_physics_verify?.[2];
  expect(reachSubmit).toMatchObject({
    job: { target: { kind: "layout", id: REACH_LAYOUT } },
  });
  const reachId = String(reachSubmit?.receiptId);
  const reachStates = await follow(
    actorSession,
    reachId,
    (job) => job.state === "completed",
  );
  // Each carry passed: one verified summary for the oven and one for the rack.
  expect(reachStates.at(-1)).toMatchObject({
    runStatus: "completed",
    failedTask: null,
    storedSummaries: 2,
  });
  // The recording has the scene of the composed cell: the parts stand where
  // the floor puts them, and the column of the floor is an obstacle.
  const reachRecording = parseKitchenSimulationJobRecordingResponse(
    (await send(`${jobsUrl}/${reachId}/recording`, actorSession, "GET")).body,
  );
  const reachScene = reachRecording?.scenes[0];
  if (!isRecord(reachScene) || !isRecord(reachScene.cell))
    throw new Error("The reach check stored no scene");
  expect(reachScene.cell).toMatchObject({
    fixture: "persistent-composed/1",
    workcell: {
      table: { position: [1.2, -0.25] },
      rack: { position: [0.95, -0.75] },
      oven: { position: [1.2, 0.5] },
      obstacles: [{ id: "storage-column" }],
    },
  });
  expect(JSON.stringify(reachScene.setup)).toContain("obstacle_storage-column");
  expect(
    (reachRecording?.artifacts ?? []).filter(
      (artifact) => artifact.role === "recording-segment",
    ).length,
  ).toBeGreaterThan(1);

  // A rack that stands out of the arm's reach: the oven carry passes, and
  // the job names the carry that failed.
  await saveFloor(reachFloor("reach-floor-far-rack", { rackX: 3.6 }));
  const farJob = await submitJob(actorSession, {
    kind: "layout",
    layoutId: "reach-floor-far-rack",
  });
  expect(farJob.status, JSON.stringify(farJob)).toBe(200);
  const farStates = await follow(
    actorSession,
    farJob.job?.jobId ?? "",
    (job) => job.state === "completed",
  );
  expect(farStates.at(-1)).toMatchObject({
    runStatus: "blocked",
    storedSummaries: 1,
  });
  expect(farStates.at(-1)?.failedTask).toContain("rack-transfer");

  // A table outside the cell: the engine refuses the workcell with its
  // reason, and the job fails with those words.
  await saveFloor(reachFloor("reach-floor-no-table", { tableZ: -1.3 }));
  const refusedJob = await submitJob(actorSession, {
    kind: "layout",
    layoutId: "reach-floor-no-table",
  });
  expect(refusedJob.status, JSON.stringify(refusedJob)).toBe(200);
  const refusedStates = await follow(
    actorSession,
    refusedJob.job?.jobId ?? "",
    (job) => job.state === "failed",
  );
  expect(refusedStates.at(-1)).toMatchObject({
    errorCode: "container_refused",
    storedSummaries: 0,
  });
  expect(refusedStates.at(-1)?.errorDetail).toContain("table");

  // A floor with no robot cell starts no job; an unknown floor is not found.
  await saveFloor(reachFloor("reach-floor-no-robot", { robot: false }));
  const noRobot = await submitJob(actorSession, {
    kind: "layout",
    layoutId: "reach-floor-no-robot",
  });
  expect(noRobot.status).toBe(422);
  expect(noRobot.error).toBe("simulation_target_invalid");
  expect(JSON.stringify(noRobot)).not.toContain("jobId");
  const noFloor = await submitJob(actorSession, {
    kind: "layout",
    layoutId: "no-such-floor",
  });
  expect(noFloor.status).toBe(404);

  // 4. A job from the control API is cancelled while it runs.
  const apiJob = await submitJob(actorSession, {
    kind: "preset",
    preset: "financier",
    pieces: 96,
  });
  expect(apiJob.status, JSON.stringify(apiJob)).toBe(200);
  const cancelId = apiJob.job?.jobId ?? "";
  expect(apiJob.quota?.reservedWallSeconds).toBe(300);
  await follow(actorSession, cancelId, (job) => job.chunks >= 2);
  const cancelled = jobAnswer(
    await send(`${jobsUrl}/${cancelId}/cancel`, actorSession, "POST", {}),
  );
  expect(cancelled.status, JSON.stringify(cancelled)).toBe(200);
  expect(cancelled.job).toMatchObject({ state: "cancelled", errorCode: null });
  expect(cancelled.quota?.reservedWallSeconds).toBe(0);
  expect(
    (await containerLog()).filter((entry) => entry.event === "destroy"),
  ).toContainEqual({ event: "destroy", name: containerName(cancelId) });
  const cancelAgain = await send(
    `${jobsUrl}/${cancelId}/cancel`,
    actorSession,
    "POST",
    {},
  );
  expect(cancelAgain.status).toBe(409);

  // 5. A container crashes after a stored chunk. The job makes no progress.
  const lostJob = await submitJob(owner, {
    kind: "preset",
    preset: "financier",
    pieces: 96,
  });
  expect(lostJob.status, JSON.stringify(lostJob)).toBe(200);
  const lostId = lostJob.job?.jobId ?? "";
  await follow(owner, lostId, (job) => job.chunks >= 1);
  await env.SIMULATION_CONTAINER_ADAPTERS.fetch(
    `http://adapters/crash/${encodeURIComponent(containerName(lostId))}`,
    { method: "POST" },
  );
  const stuck = await readJob(owner, lostId);
  expect(stuck.job?.state).toBe("running");
  // The place is taken until the lease ends.
  const blocked = await submitJob(owner, {
    kind: "preset",
    preset: "ginger-milk-tea",
    pieces: null,
  });
  expect(blocked.status).toBe(429);
  // 120 s pass with no stored chunk: the lease of the job ends.
  await fixtureDatabase()
    .prepare(
      `UPDATE kitchen_simulation_job SET lease_expires_at = ?
        WHERE organisation_id = ? AND job_id = ?`,
    )
    .bind(Date.now() - 1, ORGANISATION_ID, lostId)
    .run();
  const expired = await readJob(owner, lostId);
  expect(expired.job).toMatchObject({
    state: "expired",
    errorCode: "lease_expired",
  });
  expect(expired.quota?.reservedWallSeconds).toBe(0);
  // The place is free: a job with another robot cell runs to its end.
  const next = await submitJob(owner, {
    kind: "preset",
    preset: "ginger-milk-tea",
    pieces: null,
  });
  expect(next.status, JSON.stringify(next)).toBe(200);
  const nextStates = await follow(
    owner,
    next.job?.jobId ?? "",
    (job) => job.state === "completed",
  );
  expect(nextStates.at(-1)).toMatchObject({ storedSummaries: 1 });

  // 6. The Platform operator sets the monthly limit of this shop to the
  // seconds that it used: a submit gets 429.
  const listed = parseKitchenSimulationJobListResponse(
    (await send(jobsUrl, actorSession, "GET")).body,
  );
  expect(listed?.jobs.map((job) => job.state).sort()).toEqual([
    "cancelled",
    "completed",
    "completed",
    "completed",
    "completed",
    "expired",
    "failed",
  ]);
  const used = listed?.quota.usedWallSeconds ?? 0;
  expect(used).toBeGreaterThan(0);
  expect(listed?.quota.reservedWallSeconds).toBe(0);
  await fixtureDatabase()
    .prepare(
      `INSERT INTO kitchen_simulation_quota (
         organisation_id, max_concurrent_jobs, max_job_wall_seconds,
         monthly_wall_seconds_limit, set_by, set_at)
       VALUES (?, 1, 300, ?, 'operator', ?)`,
    )
    .bind(ORGANISATION_ID, used + 10, Date.now())
    .run();
  const atLimit = await submitJob(owner, {
    kind: "preset",
    preset: "financier",
    pieces: PIECES,
  });
  expect(atLimit.status).toBe(429);
  expect(atLimit.error).toBe("simulation_quota_exhausted");

  // 7. Without the grant the agent has no tool for server physics.
  await revokeGrant(
    ORGANISATION_ID,
    owner,
    "kitchen.physics.run",
    "organisation_role",
  );
  await postMention(
    "Ev_SERVER_PHYSICS_REVOKED",
    "1787700040.000001",
    AFTER_REVOKE,
    ROOT_TS,
  );
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(8);
  expect(recorded.offeredByTurn.at(-1)).not.toContain("kitchen_physics_verify");

  // No job Actor keeps an alarm or a row: an ended job costs nothing more.
  const actors = env.SIMULATION_JOB;
  for (const jobId of (listed?.jobs ?? []).map((job) => job.jobId)) {
    const stub = actors.get(actors.idFromName(containerName(jobId)));
    await expect
      .poll(
        () =>
          runInDurableObject(stub, async (_actor, state) => ({
            alarm: await state.storage.getAlarm(),
            rows: (await state.storage.list()).size,
          })),
        { timeout: 30_000 },
      )
      .toEqual({ alarm: null, rows: 0 });
  }

  await writeArtifact("plan-107/phase-4-server-mujoco-container-job.json", {
    journey: "server-mujoco-container-job",
    summaryKey,
    slackJob: {
      jobId: slackJobId,
      states: slackStates.map((job) => ({
        state: job.state,
        chunks: job.chunks,
        progressSteps: job.progressSteps,
        expectedSteps: job.expectedSteps,
      })),
      usedWallSeconds: finished?.usedWallSeconds,
      recordingSegments: segments.length,
    },
    scheduleBefore: {
      completedAtSeconds: before?.completedAtSeconds,
      verification: before?.verification,
    },
    scheduleAfter: {
      completedAtSeconds: after?.completedAtSeconds,
      verification: after?.verification,
    },
    reachCheck: {
      passed: reachStates.at(-1),
      rackNotReached: farStates.at(-1),
      refusedByEngine: refusedStates.at(-1),
      noRobotCell: noRobot.error,
    },
    cancelled: cancelled.job,
    expired: expired.job,
    quotaAtLimit: listed?.quota,
    containers: await containerLog(),
  });
}

const SCHEDULE_ARGS = {
  workflowId: null,
  preset: "financier",
  pieces: PIECES,
  deadlineSeconds: 21_600,
  horizonSeconds: null,
  includeNativeCell: true,
};

/** The tool call of each turn of the journey, by its number. */
function turnCall(
  recorded: Recorded,
): Readonly<{ tool: string; args: Record<string, unknown> }> | null {
  switch (recorded.turns) {
    case 2:
    case 5:
      return { tool: "kitchen_schedule_run", args: SCHEDULE_ARGS };
    case 3:
      return {
        tool: "kitchen_physics_verify",
        args: {
          action: "submit",
          workflowId: null,
          preset: "financier",
          layoutId: null,
          pieces: PIECES,
          jobId: null,
        },
      };
    case 4:
      return {
        tool: "kitchen_physics_verify",
        args: {
          action: "status",
          workflowId: null,
          preset: null,
          layoutId: null,
          pieces: null,
          jobId: recorded.jobId,
        },
      };
    case 6:
      return {
        tool: "kitchen_physics_verify",
        args: {
          action: "submit",
          workflowId: null,
          preset: null,
          layoutId: REACH_LAYOUT,
          pieces: null,
          jobId: null,
        },
      };
    default:
      return null;
  }
}

/**
 * The fake model: it asks for the permissions in the first turn, then it
 * calls the tool of each turn. It only answers; the tools produce every
 * outcome.
 */
async function replyToModel(
  recorded: Recorded,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  const offered = offeredToolNames(body);
  const called = lastCalledTool(body);
  const id = `server_physics_${String(recorded.turns)}_${String(called)}`;
  if (called === null) {
    recorded.turns += 1;
    recorded.offeredByTurn.push([...offered]);
    if (recorded.turns === 1)
      return openRouterToolCall(
        "request_permission",
        {
          capabilityIds: ["kitchen.physics.run", "kitchen.schedule.run"],
          entityTypeReads: [],
        },
        `call_${id}`,
      );
    if (recorded.turns === 2)
      expect(JSON.stringify(body.messages)).toContain(
        SLACK_PERMISSION_RESUME_TEXT,
      );
    const call = turnCall(recorded);
    if (call === null)
      return openRouterText("I have no tool for server physics now.", id);
    return offered.includes(call.tool)
      ? openRouterToolCall(call.tool, call.args, `call_${id}`)
      : openRouterToolCall("tool_search", { query: call.tool }, `call_${id}`);
  }
  const output = requireLastToolOutput(body);
  if (called === "request_permission") {
    expect(output).toContain("permission_requested");
    return openRouterText("I asked an owner for the permissions.", id);
  }
  if (called === "tool_search") {
    const call = turnCall(recorded);
    if (call === null) throw new Error("A search with no tool to call");
    return openRouterToolCall(call.tool, call.args, `call_${id}`);
  }
  const value = toolValue(output);
  (recorded.outputs[called] ??= []).push(value);
  return openRouterText(
    called === "kitchen_schedule_run"
      ? `Schedule finished with status ${String(value.status)}.`
      : `Server job ${String(value.receiptId)} is ${String(isRecord(value.job) ? value.job.state : "unknown")}.`,
    id,
  );
}
