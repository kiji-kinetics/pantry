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
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const PREVIEW_TEXT = defineMessages({
  en: {
    section: "Unaccepted native recording preview",
    summary: (outcome: string, seconds: string) =>
      `Preview only · ${outcome} · ${seconds}s recorded`,
    playback: "Preview playback",
    pause: "Pause preview",
    play: "Play preview",
    restart: "Restart preview",
    seek: "Seek within recording preview",
    completed: "Completed result",
    failed: (reason: string) => `Failed result: ${reason}`,
    runnerError: (message: string) => `Runner error: ${message}`,
    loading: "Loading 3D preview…",
    unavailable:
      "3D preview unavailable. Recording time and result remain available.",
  },
  ja: {
    section: "受け入れていないネイティブ記録のプレビュー",
    summary: (outcome, seconds) =>
      `プレビューのみ · ${outcome} · ${seconds}秒を記録`,
    playback: "プレビューの再生",
    pause: "プレビューを一時停止",
    play: "プレビューを再生",
    restart: "プレビューを最初から",
    seek: "記録のプレビュー内を移動",
    completed: "完了した結果",
    failed: (reason) => `失敗した結果: ${reason}`,
    runnerError: (message) => `実行エラー: ${message}`,
    loading: "3Dプレビューを読み込み中…",
    unavailable: "3Dプレビューは利用できません。記録の時間と結果は使えます。",
  },
});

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
    const text = PREVIEW_TEXT[portalLanguage()];
    return (
      <PlaybackTimeContext.Provider value={this.time}>
        <section
          className="recording-candidate-preview"
          aria-label={text.section}
        >
          <p>
            {text.summary(
              outcomeLabel(physicsOutcome(recording)),
              duration.toFixed(2),
            )}
          </p>
          <div ref={this.host} className="recording-candidate-scene" />
          <p role="status">{sceneStatusMessage(this.state.scene)}</p>
          <div
            className="recording-candidate-controls"
            role="group"
            aria-label={text.playback}
          >
            <button
              type="button"
              disabled={duration <= 0}
              onClick={this.playback.toggle.bind(this.playback)}
            >
              {this.state.playback === "playing" ? text.pause : text.play}
            </button>
            <button type="button" onClick={this.restart.bind(this)}>
              {text.restart}
            </button>
            <label>
              {text.seek}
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
  const text = PREVIEW_TEXT[portalLanguage()];
  switch (outcome.kind) {
    case "completed":
      return text.completed;
    case "failed":
      return text.failed(outcome.reason);
    case "execution-error":
      return text.runnerError(outcome.message);
    default:
      return assertNever(outcome, "Unexpected recording outcome");
  }
}

function sceneStatusMessage(scene: State["scene"]): string {
  const text = PREVIEW_TEXT[portalLanguage()];
  switch (scene) {
    case "loading":
      return text.loading;
    case "ready":
      return "";
    case "unavailable":
      return text.unavailable;
    default:
      return assertNever(scene, "Unexpected recording outcome");
  }
}

function ignoreSceneSelection(_selection: WorkcellSelection): void {}

function legLabel(recording: PhysicsReplay, seconds: number): string {
  return physicsLegAt(recording, seconds).label;
}
