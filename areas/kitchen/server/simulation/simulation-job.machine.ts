import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/** The longest lease of a job that waits or runs, in milliseconds. */
export const SIMULATION_JOB_LEASE_MS = 120_000;

/** The most wall seconds that the table lets one job reserve. */
const SIMULATION_JOB_MAX_WALL_SECONDS = 3_600;

/**
 * One server MuJoCo job of the Kitchen simulation (Plan 107, Phase 4). The
 * job's Actor moves it from its alarm. A job whose Actor or container is lost
 * does not stay: its lease ends, and the next submit or read of the
 * Organisation expires it, which frees its place and its reserved seconds.
 */
export const SIMULATION_JOB_MACHINE = {
  name: "kitchen_simulation_job",
  owner: "areas/kitchen/server/simulation/jobs.ts",
  store: {
    table: "kitchen_simulation_job",
    key: "job_id",
    column: "state",
    since: "COALESCE(ended_at, started_at, created_at)",
  },
  states: {
    queued: {
      kind: "initial",
      meaning:
        "A person or the agent asked for the job, and its seconds are reserved. The Actor has not started the first chunk.",
      exit: {
        kind: "due",
        reconciler: "kitchen_simulation_job_lease",
        afterMs: SIMULATION_JOB_LEASE_MS,
      },
    },
    running: {
      kind: "intermediate",
      meaning:
        "The container runs the job in chunks. Each stored chunk renews the lease.",
      exit: {
        kind: "due",
        reconciler: "kitchen_simulation_job_lease",
        afterMs:
          SIMULATION_JOB_MAX_WALL_SECONDS * 1_000 + SIMULATION_JOB_LEASE_MS,
      },
    },
    completed: {
      kind: "terminal",
      meaning:
        "The run reached its end, a block or its limit. Its recording and its physics summaries are stored.",
    },
    failed: {
      kind: "terminal",
      meaning:
        "The job stopped with a named fault: its wall seconds ran out, the container refused the run, or the engine build differs.",
    },
    cancelled: {
      kind: "terminal",
      meaning: "A person or the agent cancelled the job.",
    },
    expired: {
      kind: "terminal",
      meaning: "The lease ended with no stored chunk: the job was lost.",
    },
  },
  transitions: [
    {
      event: "start",
      from: ["queued"],
      to: "running",
      by: ["platform"],
      guards: [],
    },
    {
      event: "complete",
      from: ["running"],
      to: "completed",
      by: ["platform"],
      guards: [],
    },
    {
      event: "fail",
      from: ["queued", "running"],
      to: "failed",
      by: ["platform"],
      guards: [],
    },
    {
      event: "cancel",
      from: ["queued", "running"],
      to: "cancelled",
      by: ["person", "agent"],
      guards: ["actor_may_operate"],
    },
    {
      event: "expire",
      from: ["queued", "running"],
      to: "expired",
      by: ["platform"],
      guards: ["lease_ended"],
    },
  ],
} as const satisfies MachineDefinition;
