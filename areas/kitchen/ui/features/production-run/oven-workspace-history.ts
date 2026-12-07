import {
  parseObservationView,
  type HostView,
} from "@kiji-kinetics/production-simulation";
import { withOvenCommittedAt } from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import {
  ovenRecordingArchive,
  type OvenRecordings,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import { isRecord } from "@kiji-kinetics/std";
import type { ExecutionWorker } from "./execution-client";
import { ovenText } from "./oven-messages";
import type {
  HistoryPlayback,
  LivePhysics,
  Observation,
} from "./oven-workspace-physics";
import type { RunSession, SavedSource } from "./run-session";

export type OvenHistoryHost = Readonly<{
  isMounted(): boolean;
  getSession(): RunSession;
  getLivePhysics(): LivePhysics;
  getObservation(): Observation;
  getObservationSeconds(): string;
  readSave(worker: ExecutionWorker, view: HostView): Promise<SavedSource>;
  recordings: OvenRecordings;
  setObservation(
    observation: Observation,
    options?: Readonly<{
      observationSeconds?: string;
      clearInspection?: boolean;
      clearSelection?: boolean;
      after?: () => void;
    }>,
  ): void;
  onReturnedToLive(): void;
}>;

/**
 * Owns historical observation cursor reads and playback timer outside React
 * state, mirroring `RunSessionHost` and `FloorPlanTravelSync`.
 */
export class OvenHistoryController {
  private observationRequest = 0;
  private playbackTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly host: OvenHistoryHost;

  constructor(host: OvenHistoryHost) {
    this.host = host;
  }

  clearTimer(): void {
    if (this.playbackTimer !== null) clearTimeout(this.playbackTimer);
    this.playbackTimer = null;
  }

  invalidate(): void {
    this.clearTimer();
    this.observationRequest += 1;
  }

  returnToLive(): void {
    this.invalidate();
    this.host.setObservation(
      { kind: "live" },
      {
        clearInspection: true,
        after: () => this.host.onReturnedToLive(),
      },
    );
  }

  async observeHistory(): Promise<void> {
    const session = this.host.getSession();
    if (session.kind !== "settled") return;
    const { view } = session;
    this.invalidate();
    const at = Math.round(Number(this.host.getObservationSeconds()) * 1e6);
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at > view.time ||
      at % 2000 !== 0
    ) {
      this.host.setObservation({
        kind: "unavailable",
        message: ovenText().gridTime,
      });
      return;
    }
    this.host.setObservation(
      { kind: "loading" },
      { clearInspection: true, clearSelection: true },
    );
    await this.readObservation(at, { kind: "paused" });
  }

  play(rate: number): void {
    const observation = this.host.getObservation();
    if (
      observation.kind !== "ready" ||
      this.host.getSession().kind !== "settled"
    ) {
      return;
    }
    this.invalidate();
    this.host.setObservation(
      {
        kind: "ready",
        view: observation.view,
        physics: observation.physics,
        playback: {
          kind: "playing",
          rate,
          from: observation.view.time,
          startedAt: performance.now(),
        },
      },
      { after: () => this.schedulePlayback() },
    );
  }

  pause(): void {
    this.invalidate();
    const observation = this.host.getObservation();
    if (observation.kind !== "ready") return;
    this.host.setObservation({
      kind: "ready",
      view: observation.view,
      physics: observation.physics,
      playback: { kind: "paused" },
    });
  }

  private schedulePlayback(): void {
    this.clearTimer();
    const observation = this.host.getObservation();
    if (
      this.host.isMounted() &&
      observation.kind === "ready" &&
      observation.playback.kind === "playing"
    ) {
      this.playbackTimer = setTimeout(() => {
        void this.advancePlayback();
      }, 200);
    }
  }

  private async advancePlayback(): Promise<void> {
    const observation = this.host.getObservation();
    const session = this.host.getSession();
    if (
      !this.host.isMounted() ||
      observation.kind !== "ready" ||
      observation.playback.kind !== "playing" ||
      session.kind !== "settled"
    ) {
      return;
    }
    const playback = observation.playback;
    const elapsed =
      (performance.now() - playback.startedAt) * 1000 * playback.rate;
    const at = Math.min(
      session.view.time,
      Math.floor((playback.from + elapsed) / 2000) * 2000,
    );
    await this.readObservation(
      at,
      at === session.view.time ? { kind: "paused" } : playback,
    );
  }

  private async readObservation(
    at: number,
    playback: HistoryPlayback,
  ): Promise<void> {
    const session = this.host.getSession();
    if (session.kind !== "settled") return;
    const { worker, view } = session;
    const request = ++this.observationRequest;
    try {
      const reply = await worker.request({ kind: "observe", at });
      if (!isRecord(reply) || reply.kind !== "observed") {
        throw new Error(ovenText().noHistory);
      }
      const checked = parseObservationView(reply.observation);
      if (!checked.ok || checked.value.time !== at) {
        throw new Error(
          "The retained execution returned an invalid observation.",
        );
      }
      const livePhysics = this.host.getLivePhysics();
      let physics: LivePhysics =
        livePhysics.kind === "station"
          ? {
              kind: "unavailable",
              message: ovenText().historyOnly,
            }
          : { kind: "empty" };
      if (livePhysics.kind === "observing") {
        const saved = await this.host.readSave(worker, view);
        const cells = [];
        for (const cell of livePhysics.cells) {
          const frame = await this.host.recordings.latest(
            ovenRecordingArchive(saved.save),
            cell.scene,
            at,
          );
          cells.push({
            scene: cell.scene,
            frame: frame === null ? null : withOvenCommittedAt(frame, at),
          });
        }
        physics = { kind: "observing", cells };
      }
      if (this.host.isMounted() && request === this.observationRequest) {
        this.host.setObservation(
          {
            kind: "ready",
            view: checked.value,
            physics,
            playback,
          },
          {
            observationSeconds: String(at / 1e6),
            after: () => this.schedulePlayback(),
          },
        );
      }
    } catch (error) {
      if (this.host.isMounted() && request === this.observationRequest) {
        this.host.setObservation({
          kind: "unavailable",
          message:
            error instanceof Error ? error.message : ovenText().historyFailed,
        });
      }
    }
  }
}
