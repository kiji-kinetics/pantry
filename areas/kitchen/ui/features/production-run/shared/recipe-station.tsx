import React from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "@kiji-kinetics/std";
import { BakeryAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "../recipe-messages";
import type { RecipeFrames } from "./playback-controller";
import { Live, LiveText, useLive, useLiveEffect } from "./live";
import type { LiveSource } from "./live-value";
import "./camera-bar.css";
import "./recipe-station.css";

type RecipeScene<Sample, Preset> = Readonly<{
  load(): Promise<void>;
  setFrame(sample: Sample): void;
  setSamples(samples: readonly Sample[]): void;
  setCameraPreset(preset: Preset): void;
  dispose(): void;
}>;

type Cameras<Preset extends string> = readonly (readonly [
  Preset,
  React.ReactNode,
])[];

export const RecipeLiveSlot = React.createContext<Readonly<{
  element: HTMLElement | null;
}> | null>(null);

export function StationCard(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  const slot = React.useContext(RecipeLiveSlot);
  if (slot === null)
    return <div className="station-card">{props.children}</div>;
  return slot.element === null
    ? null
    : createPortal(props.children, slot.element);
}

export function RecipeCameraBar<Preset extends string>(
  props: Readonly<{
    className?: string;
    label: string;
    camera: Preset;
    cameras: Cameras<Preset>;
    select(camera: Preset): void;
    target?(camera: Preset): string;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <div
      className={props.className ?? "pour-over-camera-bar"}
      role="group"
      aria-label={props.label}
    >
      {props.cameras.map(([preset, label]) => (
        <button
          key={preset}
          type="button"
          data-surface-target={props.target?.(preset)}
          aria-pressed={props.camera === preset}
          onClick={() => props.select(preset)}
        >
          {label}
        </button>
      ))}
      {props.children}
      <span className="station-camera-rule" aria-hidden="true" />
      <BakeryAppearanceControl />
    </div>
  );
}

type StationProps<Sample, Preset extends string> = Readonly<{
  frames: LiveSource<RecipeFrames<Sample>>;
  scene(element: HTMLDivElement): RecipeScene<Sample, Preset>;
  sceneKey?: string;
  unavailable: string;
  attributes(sample: Sample): Readonly<Record<string, string>>;
  label: string;
  canvasLabel: string;
  camera: Preset;
  cameras: Cameras<Preset>;
  cameraBarExtra?: React.ReactNode;
  children: React.ReactNode;
}>;

type StationState<Preset> = Readonly<{
  error: string | null;
  camera: Preset;
}>;

export class RecipeStation<
  Sample,
  Preset extends string,
> extends React.Component<StationProps<Sample, Preset>, StationState<Preset>> {
  state: StationState<Preset> = { error: null, camera: this.props.camera };
  private readonly element = React.createRef<HTMLDivElement>();
  private readonly station = React.createRef<HTMLElement>();
  private visual: RecipeScene<Sample, Preset> | null = null;
  private unsubscribe: (() => void) | null = null;

  componentDidMount(): void {
    const element = this.element.current;
    if (element === null) {
      return;
    }
    this.visual = this.props.scene(element);
    this.subscribe();
    void this.load(this.visual);
  }

  private async load(visual: RecipeScene<Sample, Preset>): Promise<void> {
    try {
      await visual.load();
    } catch (error) {
      if (this.visual === visual) {
        this.setState({ error: errorMessage(error, this.props.unavailable) });
      }
    }
  }

  componentDidUpdate(prevProps: StationProps<Sample, Preset>): void {
    const rebuilt = prevProps.sceneKey !== this.props.sceneKey;
    if (rebuilt) {
      this.visual?.dispose();
      const element = this.element.current;
      if (element !== null) {
        this.visual = this.props.scene(element);
        void this.load(this.visual);
      }
    }
    if (rebuilt || prevProps.frames !== this.props.frames) {
      this.subscribe();
    }
  }

  private subscribe(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.props.frames.subscribe(this.showFrames.bind(this));
    this.showFrames(this.props.frames.get());
  }

  private showFrames(frames: RecipeFrames<Sample>): void {
    const station = this.station.current;
    if (station !== null) {
      for (const [name, value] of Object.entries(
        this.props.attributes(frames.sample),
      )) {
        station.setAttribute(name, value);
      }
    }
    if (frames.samples.length > 1) {
      this.visual?.setSamples(frames.samples);
    } else {
      this.visual?.setFrame(frames.sample);
    }
  }

  private selectCamera(camera: Preset): void {
    this.setState({ camera });
    this.visual?.setCameraPreset(camera);
  }

  componentWillUnmount(): void {
    this.unsubscribe?.();
    this.visual?.dispose();
    this.visual = null;
  }

  render(): React.ReactNode {
    return (
      <section
        ref={this.station}
        aria-label={this.props.label}
        className="pour-over-station"
      >
        <div
          ref={this.element}
          className="pour-over-canvas"
          role="img"
          aria-label={this.props.canvasLabel}
        />
        <RecipeCameraBar
          label={RECIPE_MESSAGES[portalLanguage()].station.camera}
          camera={this.state.camera}
          cameras={this.props.cameras}
          select={this.selectCamera.bind(this)}
        />
        <StationCard>
          <div className="pour-over-status">{this.props.children}</div>
        </StationCard>
        {this.state.error !== null && <p role="alert">{this.state.error}</p>}
      </section>
    );
  }
}

type SampleStationProps<Sample, Preset extends string> = Readonly<{
  sample: Sample | null;
  samples?: readonly Sample[] | undefined;
  scene(element: HTMLDivElement): RecipeScene<Sample, Preset>;
  unavailable: string;
  showAfterLoad?: boolean;
  label: string;
  attributes?: Readonly<Record<`data-${string}`, string | number | undefined>>;
  camera: Preset;
  cameras: Cameras<Preset>;
  cameraBarExtra?: React.ReactNode;
  children: React.ReactNode;
}>;

export class RecipeSampleStation<
  Sample,
  Preset extends string,
> extends React.Component<
  SampleStationProps<Sample, Preset>,
  StationState<Preset>
> {
  state: StationState<Preset> = { error: null, camera: this.props.camera };
  private readonly element = React.createRef<HTMLDivElement>();
  private visual: RecipeScene<Sample, Preset> | null = null;

  componentDidMount(): void {
    const element = this.element.current;
    if (element === null) {
      return;
    }
    this.visual = this.props.scene(element);
    this.show();
    void this.load(this.visual);
  }

  private async load(visual: RecipeScene<Sample, Preset>): Promise<void> {
    try {
      await visual.load();
      if (this.props.showAfterLoad === true && this.visual === visual) {
        this.show();
      }
    } catch (error) {
      if (this.visual === visual) {
        this.setState({ error: errorMessage(error, this.props.unavailable) });
      }
    }
  }

  componentDidUpdate(): void {
    this.show();
  }

  private show(): void {
    if (this.visual === null) {
      return;
    }
    const { sample, samples } = this.props;
    if (samples !== undefined && samples.length > 0) {
      this.visual.setSamples(samples);
      return;
    }
    if (sample !== null) {
      this.visual.setFrame(sample);
    }
  }

  private selectCamera(camera: Preset): void {
    this.setState({ camera });
    this.visual?.setCameraPreset(camera);
  }

  componentWillUnmount(): void {
    this.visual?.dispose();
    this.visual = null;
  }

  render(): React.ReactNode {
    return (
      <section
        aria-label={this.props.label}
        className="pour-over-station"
        {...this.props.attributes}
      >
        <div className="pour-over-canvas" ref={this.element} />
        <RecipeCameraBar
          label={RECIPE_MESSAGES[portalLanguage()].station.cameraView}
          camera={this.state.camera}
          cameras={this.props.cameras}
          select={this.selectCamera.bind(this)}
        >
          {this.props.cameraBarExtra}
        </RecipeCameraBar>
        {this.state.error !== null && <p role="status">{this.state.error}</p>}
        <StationCard>{this.props.children}</StationCard>
      </section>
    );
  }
}

export type RecipeStep = Readonly<{
  id: string;
  label: string;
  detail: string;
}>;

export function RecipeStepPills<Sample>(
  props: Readonly<{
    frames: LiveSource<RecipeFrames<Sample>>;
    label: string;
    steps(sample: Sample): readonly RecipeStep[];
    index(sample: Sample): number;
  }>,
): React.ReactNode {
  const steps = useLive(
    props.frames,
    (frames) => props.steps(frames.sample),
    sameSteps,
  );
  const index = useLive(props.frames, (frames) => props.index(frames.sample));
  return (
    <div
      className="pour-over-steps"
      style={{ "--station-steps": steps.length } as React.CSSProperties}
      aria-label={props.label}
    >
      {steps.map((step, position) => (
        <div
          key={step.id}
          className="pour-over-step-pill"
          data-step-state={
            index > position
              ? "done"
              : index === position
                ? "active"
                : "pending"
          }
        >
          <span>{step.label}</span>
          <strong>{step.detail}</strong>
        </div>
      ))}
    </div>
  );
}

function sameSteps(
  a: readonly RecipeStep[],
  b: readonly RecipeStep[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (step, position) =>
        step.id === b[position]?.id &&
        step.label === b[position]?.label &&
        step.detail === b[position]?.detail,
    )
  );
}

export function RecipeStageReadout<
  Sample extends Readonly<{ phase: string; stage: string }>,
>(
  props: Readonly<{
    frames: LiveSource<RecipeFrames<Sample>>;
    attribute: `data-${string}`;
  }>,
): React.ReactNode {
  const { frames } = props;
  const messages = useMessages(RECIPE_MESSAGES).station;
  return (
    <>
      <dt>{messages.stage}</dt>
      <Live source={frames} select={(f) => f.sample.phase}>
        {(phase) => (
          <LiveText
            as="dd"
            {...{ [props.attribute]: phase }}
            source={frames}
            text={stageText}
          />
        )}
      </Live>
    </>
  );
}

function stageText({
  sample,
}: RecipeFrames<Readonly<{ stage: string }>>): string {
  return sample.stage;
}

export function RecipeMeter<Sample>(
  props: Readonly<{
    frames: LiveSource<RecipeFrames<Sample>>;
    share(sample: Sample): number;
  }>,
): React.ReactNode {
  const fill = React.useRef<HTMLElement>(null);
  useLiveEffect(props.frames, (frames) => {
    const share = Math.max(0, Math.min(1, props.share(frames.sample)));
    if (fill.current !== null)
      fill.current.style.width = `${(share * 100).toFixed(1)}%`;
  });
  return (
    <dd className="station-meter" aria-hidden="true">
      <i ref={fill} />
    </dd>
  );
}
