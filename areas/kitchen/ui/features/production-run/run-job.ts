import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { JobProgress } from "./job-progress";

type RunJobSteps = Readonly<{ step: number; planned: number }>;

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
  | Readonly<{ kind: "end"; runId: number }>
  | Readonly<{ kind: "fail"; runId: number; message: string }>
  | Readonly<{ kind: "clear" }>
>;

export const IDLE_RUN_JOB: RunJob = { kind: "idle" };

export function runJobActive(job: RunJob): boolean {
  return (
    job.kind === "starting" ||
    job.kind === "running" ||
    job.kind === "reviewing" ||
    job.kind === "stopping"
  );
}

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
      return runJobActive(job) && job.runId === event.runId
        ? { kind: "failed", runId: event.runId, message: event.message }
        : job;
    case "clear":
      return job.kind === "failed" ? IDLE_RUN_JOB : job;
    default:
      return assertNever(event);
  }
}
