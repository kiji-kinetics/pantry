// The job of one browser production run (Refactor 18, step 5B). The runner
// that owns the run keeps the job beside its engine jobs, outside React, and
// moves it only with `stepRunJob`. The page reads it; nothing else writes it.

import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { JobProgress } from "./job-progress";

/** The step of the running operation, and its expected length. */
type RunJobSteps = Readonly<{ step: number; planned: number }>;

/**
 * `starting`: Run was pressed and the engine is not yet stepping; the
 * operation is null until the run picks one. `reviewing`: the run handed one
 * result back and the page shows it for review. `stopping`: Stop was pressed
 * and the run has not yet left its last step. Each variant after `idle`
 * names its run.
 */
export type RunJob = StrictUnion<
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "starting"; runId: number; operationId: string | null }>
  | Readonly<{
      kind: "running";
      runId: number;
      operationId: string;
      steps?: RunJobSteps;
    }>
  | Readonly<{ kind: "reviewing"; runId: number; operationId: string }>
  | Readonly<{ kind: "stopping"; runId: number }>
  | Readonly<{ kind: "failed"; runId: number; message: string }>
>;

export type RunJobEvent = StrictUnion<
  | Readonly<{ kind: "start"; runId: number }>
  | Readonly<{
      kind: "progress";
      runId: number;
      operationId: string;
      progress: JobProgress;
    }>
  | Readonly<{ kind: "review"; runId: number; operationId: string }>
  | Readonly<{ kind: "stop"; runId: number }>
  /** The run ended: it finished, it stopped, or its review was shown. */
  | Readonly<{ kind: "end"; runId: number }>
  | Readonly<{ kind: "fail"; runId: number; message: string }>
  /** The page replaced the run: a failed job goes away. */
  | Readonly<{ kind: "clear" }>
>;

export const IDLE_RUN_JOB: RunJob = { kind: "idle" };

/** True while a run holds the page: Run is refused and Stop shows. */
export function runJobActive(job: RunJob): boolean {
  return (
    job.kind === "starting" ||
    job.kind === "running" ||
    job.kind === "reviewing" ||
    job.kind === "stopping"
  );
}

/** The next job; an event of another run, or one that does not apply, keeps it. */
export function stepRunJob(job: RunJob, event: RunJobEvent): RunJob {
  switch (event.kind) {
    case "start":
      return runJobActive(job)
        ? job
        : { kind: "starting", runId: event.runId, operationId: null };
    case "progress":
      if (
        (job.kind !== "starting" && job.kind !== "running") ||
        job.runId !== event.runId
      )
        return job;
      return event.progress.stage === "loading"
        ? {
            kind: "starting",
            runId: event.runId,
            operationId: event.operationId,
          }
        : {
            kind: "running",
            runId: event.runId,
            operationId: event.operationId,
            steps: {
              step: event.progress.step,
              planned: event.progress.planned,
            },
          };
    case "review":
      return (job.kind === "starting" || job.kind === "running") &&
        job.runId === event.runId
        ? {
            kind: "reviewing",
            runId: event.runId,
            operationId: event.operationId,
          }
        : job;
    case "stop":
      return (job.kind === "starting" ||
        job.kind === "running" ||
        job.kind === "reviewing") &&
        job.runId === event.runId
        ? { kind: "stopping", runId: event.runId }
        : job;
    case "end":
      return runJobActive(job) && job.runId === event.runId
        ? IDLE_RUN_JOB
        : job;
    case "fail":
      // The first fault of a run is its cause; a later one keeps it.
      return runJobActive(job) && job.runId === event.runId
        ? { kind: "failed", runId: event.runId, message: event.message }
        : job;
    case "clear":
      return job.kind === "failed" ? IDLE_RUN_JOB : job;
    default:
      return assertNever(event);
  }
}
