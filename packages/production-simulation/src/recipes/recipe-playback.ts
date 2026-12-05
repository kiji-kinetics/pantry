// One playback kernel for the recipe models (Refactor 18, step 16, F26). A
// model gives the sample of each step; the kernel advances the steps and keeps
// the end. Before this step each model derived its phase from the time at each
// call and did not keep its outcome, so a caller that stepped an ended run
// again got samples past the end, and a failed run could then read
// "completed".

/** The steps of one recipe run. A run that reached an outcome stays there. */
export class RecipePlayback<Sample extends Readonly<{ outcome: unknown }>> {
  private step = 0;
  private end: Sample | null = null;
  private readonly sampleAt: (step: number) => Sample;

  /** `sampleAt` gives the sample of a step number, from 1. */
  constructor(sampleAt: (step: number) => Sample) {
    this.sampleAt = sampleAt;
  }

  /** Up to `steps` samples; one sample, the end, once the run has ended. */
  stepBatch(steps: number): readonly Sample[] {
    if (this.end !== null) return [this.end];
    const out: Sample[] = [];
    for (let i = 0; i < steps; i++) {
      this.step += 1;
      const sample = this.sampleAt(this.step);
      out.push(sample);
      if (sample.outcome !== null) {
        this.end = sample;
        break;
      }
    }
    return out;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function smoothstep(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): readonly [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
