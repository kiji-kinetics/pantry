import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { isRecord } from "@kiji-kinetics/std";
import { Type } from "typebox";

import { readKitchenSimulationRecording } from "../simulation/job-commands";
import {
  listSimulationJobs,
  readSimulationJob,
  simulationJobStateAt,
  type SimulationJobRow,
} from "../simulation/jobs";

const JOBS = 20;
/** The robot cells that one job can have. */
const CELLS = 16;
const FILES = 20;
/** One physics step is 2 ms of the run. */
const STEPS_PER_SECOND = 500;

const JOB = {
  jobId: RECORD_ID,
  /** The recipe, the floor or the example that the job checked. */
  checked: Type.Object({
    kind: oneOf(["preset", "workflow", "layout"]),
    id: RECORD_ID,
    title: writtenText("member", 160),
  }),
  state: oneOf([
    "queued",
    "running",
    "completed",
    "failed",
    "cancelled",
    "expired",
  ]),
  /** How the run itself ended, such as `completed` or `blocked`. */
  result: orNull(writtenText("pantry", 80)),
  fault: orNull(CODE_WORD),
  failedTask: orNull(writtenText("pantry", 200)),
  simulatedSeconds: Type.Number(),
  createdAt: ISO_TIME,
  endedAt: orNull(ISO_TIME),
};

/** A job as it is now. A lost job reads as expired, and its row stays. */
function jobOf(row: SimulationJobRow, now: number) {
  const state = simulationJobStateAt(row, now);
  return {
    jobId: row.job_id,
    checked: {
      kind: row.target_kind,
      id: row.target_id,
      title: row.target_title,
    },
    state,
    result: row.run_status,
    fault: state === row.state ? row.error_code : "lease_expired",
    failedTask: row.failed_task,
    simulatedSeconds: row.progress_steps / STEPS_PER_SECOND,
    createdAt: isoTime(row.created_at),
    endedAt: isoTimeOrNull(row.ended_at),
  };
}

/** The robot checks that ran on the server. */
export const physicsJobsRead = defineRead({
  id: "physics_jobs.read",
  title: { en: "Robot checks", ja: "ロボットの物理検証" },
  description:
    "Read the newest robot checks that ran on the server: what each one checked, its state and how it ended. A check simulates the robot steps of a recipe or of a floor with real physics. expired means that the check was lost before its end. Use the jobId with physics_recording_read for what a check recorded. To start or to stop a check, use kitchen_physics_verify.",
  words: {
    en: "robot checks, physics simulation, did the robot check pass, verification of the robot, which checks failed, physics jobs, simulation runs on the server, robot test, robot arm, why did the robot stop, last robot test",
    ja: "ロボットの検証、物理シミュレーション、検証は成功しましたか、失敗した検証、ロボットの動作確認、サーバーの検証一覧、ロボットのテスト、ロボットアーム、止まった理由",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "physics_jobs", id: null }),
  view: Type.Object(boundedList("jobs", Type.Object(JOB), JOBS)),
  run: async ({ scope, now }: ReadContext<Env>) => {
    const rows = await listSimulationJobs(
      scope.database,
      scope.organisationId,
      JOBS + 1,
    );
    return {
      kind: "found",
      view: {
        jobs: rows.map((row) => jobOf(row, now)),
        more: rows.length > JOBS,
      },
    };
  },
});

/** What one robot check recorded, as facts about its files. */
export const physicsRecordingRead = defineRead({
  id: "physics_recording.read",
  title: { en: "Recording of a robot check", ja: "ロボット検証の記録" },
  description:
    "Read what one robot check recorded: its robot cells, and its files with their kind, size and SHA-256 digest. It gives the facts of the files, not their content: a person watches the recording in the simulator. recording null means that the check stored nothing yet. bytes counts all files. Give the jobId of physics_jobs_read or kitchen_physics_verify.",
  words: {
    en: "recording of the robot, files of the physics run, how big is the recording, robot cells in the run, artifacts of the simulation, replay of the robot check",
    ja: "ロボットの記録、検証の録画、記録のファイル、記録の大きさ、ロボットセル、シミュレーションの成果物、再生データ",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    {
      jobId: Type.String({
        pattern: "^[a-z0-9][a-z0-9-]{0,63}$",
        description: "The jobId of physics_jobs_read.",
      }),
    },
    { additionalProperties: false },
  ),
  subject: ({ jobId }) => ({ type: "physics_recording", id: jobId }),
  view: Type.Object({
    ...JOB,
    recording: orNull(
      Type.Object({
        cells: Type.Object(
          boundedList(
            "items",
            Type.Object({ cellId: RECORD_ID, fixture: RECORD_ID }),
            CELLS,
          ),
        ),
        bytes: Type.Integer(),
        count: Type.Integer(),
        ...boundedList(
          "files",
          Type.Object({
            kind: oneOf([
              "recording-segment",
              "cell-checkpoint",
              "native-request",
            ]),
            bytes: Type.Integer(),
            sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
          }),
          FILES,
        ),
      }),
    ),
  }),
  run: async ({ env, scope, now }: ReadContext<Env>, { jobId }) => {
    const [row, recording] = await Promise.all([
      readSimulationJob(scope.database, scope.organisationId, jobId),
      readKitchenSimulationRecording({ env, scope, jobId }),
    ]);
    if (row === null) return { kind: "missing" };
    return {
      kind: "found",
      view: {
        ...jobOf(row, now),
        recording: recording.ok
          ? {
              cells: {
                items: recording.value.scenes.flatMap(cellOf),
                more: false,
              },
              bytes: recording.value.artifacts.reduce(
                (sum, { byteLength }) => sum + byteLength,
                0,
              ),
              count: recording.value.artifacts.length,
              files: recording.value.artifacts.map(
                ({ role, byteLength, digest }) => ({
                  kind: role,
                  bytes: byteLength,
                  sha256: digest,
                }),
              ),
              more: recording.value.artifacts.length > FILES,
            }
          : null,
      },
    };
  },
});

/** The robot cell of a stored scene: its id and the kind of its station. */
function cellOf(
  scene: unknown,
): readonly Readonly<{ cellId: string; fixture: string }>[] {
  const cell = isRecord(scene) && isRecord(scene.cell) ? scene.cell : null;
  return typeof cell?.cellId === "string" && typeof cell.fixture === "string"
    ? [{ cellId: cell.cellId, fixture: cell.fixture }]
    : [];
}
