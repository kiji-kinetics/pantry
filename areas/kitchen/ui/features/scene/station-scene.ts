import type * as THREE from "three";
import { disposeTree } from "./dispose";
import { SceneHost, type SceneHostOptions } from "./scene-host";
import { stepSceneLife, type SceneLife } from "./scene-life";

export type StationPlayback<Sample> = Readonly<{
  durationMs: number;
  interpolate: ((first: Sample, next: Sample, u: number) => Sample) | null;
  jumps?: (shown: Sample, samples: readonly Sample[]) => boolean;
}>;

type StationParts = Readonly<Record<string, THREE.Object3D>>;

export abstract class StationScene<
  Sample,
  Preset extends string,
  Parts extends StationParts = StationParts,
> {
  protected readonly host: SceneHost;
  protected readonly scene: THREE.Scene;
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

  protected abstract loadParts(signal: AbortSignal): Promise<Parts>;

  protected abstract attach(parts: Parts): void;

  protected abstract show(sample: Sample, now: number): void;

  protected animate(_now: number, _playing: boolean): void {}

  protected release(): void {}

  protected texture<T extends THREE.Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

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
