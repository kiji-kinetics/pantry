/**
 * Spaces repeated work on a slow device, for example the frames of a 3D view
 * without a GPU, where one frame can take seconds. The next run waits as long
 * as the shorter of the last two runs took, so that the page stays free for
 * input between slow runs.
 *
 * One long run does not set the wait. With SwiftShader, the first frame of a
 * renderer waited about 7 s for its shaders to compile. When the last run
 * alone set the wait, the frame with the loaded models came 7 s after the
 * models loaded (Refactor 19).
 */
export class FramePace {
  private end = 0;
  private costs: [number, number] = [0, 0];

  /** Milliseconds until the next run may start. */
  wait(): number {
    return Math.max(0, this.end + Math.min(...this.costs) - performance.now());
  }

  /** Records a run that started at `started` and ends now. */
  ran(started: number): void {
    this.end = performance.now();
    this.costs = [this.costs[1], this.end - started];
  }
}
