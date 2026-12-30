import React from "react";
import type {
  PlaybackSnapshot,
  PlaybackUpdate,
} from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { PlaybackController } from "./playback-controller";
import {
  LiveValue,
  type LiveSource,
} from "../production-run/shared/live-value";

type Host = Readonly<{
  snapshot(): PlaybackSnapshot;
  run(): Run | null;
  commit(update: PlaybackUpdate): void;
}>;

export class SimulatorPlayback {
  readonly time = new LiveValue(0);
  private readonly controller: PlaybackController;
  private committed = 0;
  private boundaries: Readonly<{ run: Run; times: Float64Array }> | null = null;

  constructor(private readonly host: Host) {
    this.controller = new PlaybackController(
      this.snapshot.bind(this),
      this.update.bind(this),
    );
  }

  snapshot(): PlaybackSnapshot {
    const snapshot = this.host.snapshot();
    return snapshot.playback === "playing"
      ? { ...snapshot, time: this.time.get() }
      : snapshot;
  }

  synced(): void {
    const snapshot = this.host.snapshot();
    if (snapshot.playback === "playing") this.controller.play();
    else this.controller.stop();
    if (snapshot.time !== this.committed) {
      this.committed = snapshot.time;
      this.time.set(snapshot.time);
    }
  }

  stop(): void {
    this.controller.stop();
  }

  pause(): void {
    this.controller.pause();
  }

  private update(update: PlaybackUpdate): void {
    this.time.set(update.time);
    const commit =
      update.playback !== this.host.snapshot().playback ||
      this.step(update.time) !== this.step(this.committed);
    if (!commit) return;
    this.committed = update.time;
    this.host.commit(update);
  }

  private step(time: number): number {
    const times = this.eventTimes();
    let low = 0;
    let high = times.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((times[middle] ?? Infinity) <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private eventTimes(): Float64Array {
    const run = this.host.run();
    if (run === null) return new Float64Array();
    if (this.boundaries?.run !== run) {
      const times = new Set<number>(run.events);
      for (const interval of run.intervals) {
        times.add(interval.start);
        times.add(interval.end);
      }
      this.boundaries = {
        run,
        times: Float64Array.from([...times].sort((a, b) => a - b)),
      };
    }
    return this.boundaries.times;
  }
}

export const PlaybackTimeContext = React.createContext<LiveSource<number>>(
  new LiveValue(0),
);
