import type * as THREE from "three";
import { disposeTree } from "./dispose";
import { SceneHost, type SceneHostOptions } from "./scene-host";
import { stepSceneLife, type SceneLife } from "./scene-life";

/** How a station plays the samples of one playback tick. */
export type StationPlayback<Sample> = Readonly<{
  /** The time over which one batch of samples plays. */
  durationMs: number;
  /** Blends two samples. Null shows each sample of the batch in turn. */
  interpolate: ((first: Sample, next: Sample, u: number) => Sample) | null;
  /**
   * True when the scene shows the last sample at once and plays no batch:
   * for example a step back, a long gap or the end of the run.
   */
  jumps?: (shown: Sample, samples: readonly Sample[]) => boolean;
}>;

/** The models that a load gives: each one is a root that `attach` places. */
type StationParts = Readonly<Record<string, THREE.Object3D>>;

/**
 * The base of a recipe station scene (Refactor 18, step 9). It owns the
 * renderer through `SceneHost`, the scene life, the load guard, the batch
 * play, the textures that the scene makes and the dispose. A station builds
 * its fixed parts in its constructor, loads its models in `loadParts`, places
 * them in `attach` and shows a sample in `show`.
 *
 * One rule for every station: a sample is kept at once and shown once the
 * scene is ready. A dispose during a load frees the models of that load.
 */
export abstract class StationScene<
  Sample,
  Preset extends string,
  Parts extends StationParts = StationParts,
> {
  protected readonly host: SceneHost;
  protected readonly scene: THREE.Scene;
  /** The last sample that the station keeps; it shows it when ready. */
  protected shown: Sample | null = null;
  private life: SceneLife = "idle";
  private loads = 0;
  private batch: readonly Sample[] = [];
  private batchStartedAt = 0;
  private readonly textures = new Set<THREE.Texture>();

  protected constructor(
    options: Omit<SceneHostOptions, "step">,
    private readonly playback: StationPlayback<Sample>,
  ) {
    this.host = new SceneHost({ ...options, step: this.step.bind(this) });
    this.scene = this.host.scene;
  }

  get status(): SceneLife {
    return this.life;
  }

  /**
   * Loads the models of the station. A later load replaces an earlier one,
   * and the models of a replaced or disposed load are freed.
   */
  async load(): Promise<void> {
    if (this.life === "disposed") return;
    const load = ++this.loads;
    this.life = stepSceneLife(this.life, "load");
    let parts: Parts;
    try {
      parts = await this.loadParts(this.host.signal);
    } catch (error) {
      if (!this.current(load)) return;
      this.life = stepSceneLife(this.life, "fail");
      throw error;
    }
    if (!this.current(load)) {
      for (const part of Object.values(parts)) disposeTree(part);
      return;
    }
    this.attach(parts);
    this.life = stepSceneLife(this.life, "loaded");
    if (this.shown !== null) this.show(this.shown, performance.now());
    this.host.requestFrame();
  }

  setFrame(sample: Sample): void {
    this.batch = [sample];
    this.batchStartedAt = performance.now();
    this.display(sample, this.batchStartedAt);
    this.host.requestFrame();
  }

  /** Plays the samples of one playback tick, from the sample on show. */
  setSamples(samples: readonly Sample[]): void {
    const last = samples.at(-1);
    if (last === undefined) return;
    const shown = this.shown;
    if (shown === null || this.playback.jumps?.(shown, samples) === true) {
      this.setFrame(last);
      return;
    }
    this.batch = [shown, ...samples];
    this.batchStartedAt = performance.now();
    this.host.requestFrame();
  }

  abstract setCameraPreset(preset: Preset): void;

  dispose(): void {
    if (this.life === "disposed") return;
    this.life = stepSceneLife(this.life, "dispose");
    this.release();
    for (const texture of this.textures) texture.dispose();
    this.textures.clear();
    this.host.dispose();
  }

  /** Loads the models of the station. The signal aborts on dispose. */
  protected abstract loadParts(signal: AbortSignal): Promise<Parts>;

  /** Places the models of a load in the scene. */
  protected abstract attach(parts: Parts): void;

  /** Shows one sample; it runs only while the scene is ready. */
  protected abstract show(sample: Sample, now: number): void;

  /** Moves the effects that run on time, at each frame of a ready scene. */
  protected animate(_now: number, _playing: boolean): void {}

  /** Frees what the station holds outside its scene graph. */
  protected release(): void {}

  /** Keeps a texture that the station made; the dispose frees it. */
  protected texture<T extends THREE.Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

  /**
   * Waits for a model that the station adds after its load, for example
   * another appliance. Null when the scene was disposed: the model is freed.
   */
  protected async guard<T extends THREE.Object3D>(
    load: Promise<T>,
  ): Promise<T | null> {
    let part: T;
    try {
      part = await load;
    } catch (error) {
      if (this.life === "disposed") return null;
      throw error;
    }
    if (this.life !== "disposed") return part;
    disposeTree(part);
    return null;
  }

  private current(load: number): boolean {
    return this.life !== "disposed" && load === this.loads;
  }

  private display(sample: Sample, now: number): void {
    this.shown = sample;
    if (this.life === "ready") this.show(sample, now);
  }

  private step(now: number): boolean {
    if (this.life !== "ready") return false;
    const playing = this.batch.length > 1;
    if (playing) this.playBatch(now);
    this.animate(now, playing);
    return this.batch.length > 1;
  }

  private playBatch(now: number): void {
    const { durationMs, interpolate } = this.playback;
    const batch = this.batch;
    // The time of an animation frame can be a little before the time of the
    // batch start, so the play starts at the first sample, not before it.
    const alpha = Math.min(
      1,
      Math.max(0, (now - this.batchStartedAt) / durationMs),
    );
    if (interpolate === null) {
      const index = Math.min(
        batch.length - 1,
        Math.floor(alpha * batch.length),
      );
      this.display(batch[index]!, now);
    } else {
      const scaled = alpha * (batch.length - 1);
      const index = Math.min(batch.length - 2, Math.floor(scaled));
      this.display(
        interpolate(batch[index]!, batch[index + 1]!, scaled - index),
        now,
      );
    }
    if (alpha >= 1) this.batch = [batch.at(-1)!];
  }
}
