import React from "react";
import type {
  KitchenSimulationJob,
  KitchenSimulationJobTarget,
} from "@kiji-kinetics/kitchen-control-api";
import { refusalMessage } from "@kiji-kinetics/control/portal/control-client";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { useLatestRead } from "@kiji-kinetics/ui/use-latest-read";
import { useMutation } from "@kiji-kinetics/ui/use-mutation";
import {
  JobRecordingPlayer,
  type JobRecordingSource,
} from "./job-recording-player";
import {
  cancelSimulationJob,
  readSimulationArtifact,
  readSimulationJobs,
  readSimulationRecording,
  saveSimulationRun,
  submitSimulationJob,
} from "./simulation-job-requests";

const MESSAGES = defineMessages({
  en: {
    verify: "Verify on server",
    cancel: "Cancel",
    play: "Play recording",
    hide: "Hide recording",
    save: "Save run",
    saved: (name: string) => `Saved as "${name}" in the saved runs.`,
    saveFailed: "The run could not be saved.",
    runName: (title: string) => `${title} (server)`,
    refused: "The server job did not start.",
    state: {
      queued: "The server job waits to start.",
      running: (percent: number, seconds: number) =>
        `The server job runs: ${percent}% of the schedule, ${seconds} s used.`,
      completed: (steps: number) =>
        `The server job finished. It stored ${steps} verified physics summary(ies).`,
      failed: (code: string) => `The server job stopped (${code}).`,
      cancelled: "The server job was cancelled.",
      expired: "The server job was lost and ended.",
    },
    quota: (left: number) => `${left} server seconds left this month.`,
  },
  ja: {
    verify: "サーバーで検証",
    cancel: "キャンセル",
    play: "記録を再生",
    hide: "記録を閉じる",
    save: "実行を保存",
    saved: (name) => `保存済みの実行に「${name}」として保存しました。`,
    saveFailed: "実行を保存できませんでした。",
    runName: (title) => `${title}（サーバー）`,
    refused: "サーバージョブを開始できませんでした。",
    state: {
      queued: "サーバージョブは開始を待っています。",
      running: (percent, seconds) =>
        `サーバージョブを実行中：スケジュールの${percent}%、${seconds}秒使用。`,
      completed: (steps) =>
        `サーバージョブが完了しました。検証済みの物理サマリーを${steps}件保存しました。`,
      failed: (code) => `サーバージョブが停止しました（${code}）。`,
      cancelled: "サーバージョブはキャンセルされました。",
      expired: "サーバージョブは失われ、終了しました。",
    },
    quota: (left) => `今月の残りサーバー時間：${left}秒。`,
  },
});

const POLL_MS = 1_500;

function active(job: KitchenSimulationJob | undefined): boolean {
  return job?.state === "queued" || job?.state === "running";
}

/**
 * Plan 107 Phase 4: "Verify on server" for one schedule target. It starts a
 * server MuJoCo job, shows the job of this target while it runs, and plays
 * the recording of the finished job. `onVerified` runs one time when a job
 * that this control followed finishes, so that the page reads its result
 * again with the verified steps.
 */
export function ServerPhysicsVerify(
  props: Readonly<{
    organisationId: string;
    canManage: boolean;
    target: KitchenSimulationJobTarget;
    onVerified(): void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { organisationId, target } = props;
  const targetId = target.kind === "preset" ? target.preset : target.workflowId;
  const [polling, setPolling] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const read = React.useCallback(
    (signal: AbortSignal) => readSimulationJobs(organisationId, signal),
    [organisationId],
  );
  // A poll runs only while a job of this page waits or runs.
  const jobs = useLatestRead(read, {
    everyMs: polling ? POLL_MS : undefined,
    pauseWhenHidden: true,
  });
  const submit = useMutation(
    (_input: null, idempotencyKey: string) =>
      submitSimulationJob(organisationId, target, idempotencyKey),
    jobs.reload,
  );
  const cancel = useMutation(
    (jobId: string, idempotencyKey: string) =>
      cancelSimulationJob(organisationId, jobId, idempotencyKey),
    jobs.reload,
  );
  const [savedName, setSavedName] = React.useState<string | null>(null);
  const save = useMutation(
    async (
      run: Readonly<{ jobId: string; name: string }>,
      idempotencyKey: string,
    ) =>
      setSavedName(
        await saveSimulationRun(
          organisationId,
          run.jobId,
          run.name,
          idempotencyKey,
        ),
      ),
  );

  const list = jobs.read.kind === "ready" ? jobs.read.value : null;
  const job = list?.jobs.find(
    (item) => item.target.kind === target.kind && item.target.id === targetId,
  );
  const running = active(job);
  const followed = React.useRef<string | null>(null);
  React.useEffect(() => {
    setPolling(running);
    if (job === undefined) return;
    if (running) followed.current = job.jobId;
    else if (followed.current === job.jobId && job.state === "completed") {
      followed.current = null;
      props.onVerified();
    }
  }, [job?.jobId, job?.state, running]);

  const source = React.useMemo<JobRecordingSource | null>(
    () =>
      job === undefined
        ? null
        : {
            read: () => readSimulationRecording(organisationId, job.jobId),
            readArtifact: (digest) =>
              readSimulationArtifact(organisationId, job.jobId, digest),
          },
    [organisationId, job?.jobId],
  );

  const failure = submit.state("submit");
  const left =
    list === null
      ? null
      : Math.max(
          0,
          list.quota.monthlyWallSecondsLimit -
            list.quota.usedWallSeconds -
            list.quota.reservedWallSeconds,
        );
  return (
    <div
      className="server-physics-verify"
      data-job-state={job?.state ?? "none"}
    >
      {props.canManage && (
        <Button
          type="button"
          variant="secondary"
          disabled={running || submit.busy}
          onClick={() => void submit.run("submit", null)}
        >
          {text.verify}
        </Button>
      )}
      {failure.kind === "failed" && (
        <p role="alert">{refusalMessage(failure.error) ?? text.refused}</p>
      )}
      {job !== undefined && (
        <p role="status">
          {job.state === "running"
            ? text.state.running(
                Math.min(
                  100,
                  Math.floor((job.progressSteps / job.expectedSteps) * 100),
                ),
                job.usedWallSeconds,
              )
            : job.state === "completed"
              ? text.state.completed(job.storedSummaries)
              : job.state === "failed"
                ? text.state.failed(job.errorCode ?? "")
                : text.state[job.state]}
        </p>
      )}
      {running && props.canManage && job !== undefined && (
        <Button
          type="button"
          variant="danger"
          disabled={cancel.busy}
          onClick={() => void cancel.run("cancel", job.jobId)}
        >
          {text.cancel}
        </Button>
      )}
      {job?.state === "completed" && (
        <Button
          type="button"
          variant="link"
          onClick={() => setRecording(!recording)}
        >
          {recording ? text.hide : text.play}
        </Button>
      )}
      {job?.state === "completed" && props.canManage && (
        <Button
          type="button"
          variant="secondary"
          disabled={save.busy}
          onClick={() =>
            void save.run("save", {
              jobId: job.jobId,
              name: text.runName(job.target.title).slice(0, 80),
            })
          }
        >
          {text.save}
        </Button>
      )}
      {savedName !== null && <p role="status">{text.saved(savedName)}</p>}
      {save.state("save").kind === "failed" && (
        <p role="alert">{text.saveFailed}</p>
      )}
      {left !== null && <p>{text.quota(left)}</p>}
      {recording && job?.state === "completed" && source !== null && (
        <JobRecordingPlayer source={source} />
      )}
    </div>
  );
}
