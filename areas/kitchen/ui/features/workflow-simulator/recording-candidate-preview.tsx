import React from "react";
import type {
  PhysicsOutcome,
  PhysicsReplay,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { PlaybackController } from "./playback-controller";
import type {
  PlaybackSnapshot,
  PlaybackUpdate,
} from "@kiji-kinetics/production-simulation/simulator/playback-state";
import {
  physicsDuration,
  physicsLegAt,
  physicsOutcome,
} from "@kiji-kinetics/production-simulation/recipes/bakery/physics-playback";
import { PhysicsSceneHost } from "./spatial/physics-scene-host";
import type { WorkcellSelection } from "@kiji-kinetics/production-simulation/simulator/selection";
import type { RecordedFitEvent } from "./spatial/floor-plan-geometry";
import "./recording-candidate-preview.css";
import { assertNever } from "@kiji-kinetics/std";
import { LiveValue } from "../production-run/shared/live-value";
import { LiveText } from "../production-run/shared/live";
import {
  PlaybackScrubber,
  PlaybackTimeContext,
  elapsedText,
} from "./playback-cursor";

type Props = Readonly<{ recording: PhysicsReplay }>;
type State = Readonly<{
  playback: "paused" | "playing";
  scene: "loading" | "ready" | "unavailable";
}>;

/**
 * A preview of a native recording before a person accepts it. The preview
 * time is a live value: the scene, the scrubber and the time text follow it
 * with no React render, and React renders only at play, pause and a change
 * of the scene status.
 */
export class RecordingCandidatePreview extends React.Component<Props, State> {
  state: State = { playback: "paused", scene: "loading" };
  private readonly time = new LiveValue(0);
  private unsubscribeTime: (() => void) | null = null;
  private readonly host = React.createRef<HTMLDivElement>();
  private readonly playback = new PlaybackController(
    this.snapshot.bind(this),
    this.updatePlayback.bind(this),
  );
  private readonly sceneHost = new PhysicsSceneHost({
    fallback: "message",
    camera: "reset",
    select: ignoreSceneSelection,
    changed: this.sceneChanged.bind(this),
    inspectEvent: this.inspectFinding.bind(this),
    pause: this.pause.bind(this),
  });
  private get scene() {
    return this.sceneHost.webgl;
  }
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
    this.unsubscribeTime = this.time.subscribe(this.drawTime.bind(this));
    void this.loadScene();
  }

  componentDidUpdate(previous: Props): void {
    if (previous.recording !== this.props.recording) {
      this.playback.stop();
      this.time.set(0);
      this.setState(
        { playback: "paused", scene: "loading" },
        this.loadScene.bind(this),
      );
    }
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.unsubscribeTime?.();
    this.playback.stop();
    this.disposeScene();
  }

  private drawTime(): void {
    this.scene?.update({
      seconds: this.time.get(),
      workcell: { kind: "empty" },
      layout: null,
      trays: null,
    });
  }

  private snapshot(): PlaybackSnapshot {
    return {
      time: this.time.get(),
      playback: this.state.playback,
      speed: 1,
      end: physicsDuration(this.props.recording),
    };
  }

  private updatePlayback(update: PlaybackUpdate): void {
    if (!this.mounted) return;
    this.time.set(update.time);
    if (update.playback !== this.state.playback)
      this.setState({ playback: update.playback });
  }

  /** Stops the preview at a time that a person chose. */
  private stopAt(time: number): void {
    this.playback.stop();
    this.time.set(time);
    this.setState({ playback: "paused" });
  }

  private seek(event: React.ChangeEvent<HTMLInputElement>): void {
    this.stopAt(Number(event.currentTarget.value));
  }

  private restart(): void {
    this.stopAt(0);
  }

  private disposeScene(): void {
    this.sceneHost.dispose();
  }
  private sceneChanged(
    status: "empty" | "loading" | "ready" | "unavailable",
  ): void {
    if (!this.mounted) return;
    this.setState({ scene: status === "empty" ? "loading" : status });
    this.drawTime();
  }
  private async loadScene(): Promise<void> {
    if (this.host.current !== null)
      await this.sceneHost.load(this.host.current, this.props.recording);
  }

  private inspectFinding(event: RecordedFitEvent): void {
    if (!this.mounted || event.recording !== this.props.recording) return;
    this.stopAt(event.time);
  }

  private pause(): void {
    this.playback.stop();
    this.setState({ playback: "paused" });
  }

  render(): React.ReactNode {
    const recording = this.props.recording;
    const duration = physicsDuration(recording);
    return (
      <PlaybackTimeContext.Provider value={this.time}>
        <section
          className="recording-candidate-preview"
          aria-label="Unaccepted native recording preview"
        >
          <p>
            Preview only · {outcomeLabel(physicsOutcome(recording))} ·{" "}
            {duration.toFixed(2)}s recorded
          </p>
          <div ref={this.host} className="recording-candidate-scene" />
          <p role="status">{sceneStatusMessage(this.state.scene)}</p>
          <div
            className="recording-candidate-controls"
            role="group"
            aria-label="Preview playback"
          >
            <button
              type="button"
              disabled={duration <= 0}
              onClick={this.playback.toggle.bind(this.playback)}
            >
              {this.state.playback === "playing"
                ? "Pause preview"
                : "Play preview"}
            </button>
            <button type="button" onClick={this.restart.bind(this)}>
              Restart preview
            </button>
            <label>
              Seek within recording preview
              <PlaybackScrubber
                min={0}
                end={Math.max(duration, 0.01)}
                step={0.01}
                onChange={this.seek.bind(this)}
              />
            </label>
          </div>
          <output aria-live="off">
            <LiveText
              source={this.time}
              text={legLabel.bind(null, recording)}
            />{" "}
            · <LiveText source={this.time} text={elapsedText} /> /{" "}
            {elapsedText(duration)}
          </output>
        </section>
      </PlaybackTimeContext.Provider>
    );
  }
}

function outcomeLabel(outcome: PhysicsOutcome): string {
  switch (outcome.kind) {
    case "completed":
      return "Completed result";
    case "failed":
      return `Failed result: ${outcome.reason}`;
    case "execution-error":
      return `Runner error: ${outcome.message}`;
    default:
      return assertNever(outcome, "Unexpected recording outcome");
  }
}

function sceneStatusMessage(scene: State["scene"]): string {
  switch (scene) {
    case "loading":
      return "Loading 3D preview…";
    case "ready":
      return "";
    case "unavailable":
      return "3D preview unavailable. Recording time and result remain available.";
    default:
      return assertNever(scene, "Unexpected recording outcome");
  }
}

function ignoreSceneSelection(_selection: WorkcellSelection): void {}

function legLabel(recording: PhysicsReplay, seconds: number): string {
  return physicsLegAt(recording, seconds).label;
}
