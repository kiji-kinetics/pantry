export class FramePace {
  private end = 0;
  private costs: [number, number] = [0, 0];

  wait(): number {
    return Math.max(0, this.end + Math.min(...this.costs) - performance.now());
  }

  ran(started: number): void {
    this.end = performance.now();
    this.costs = [this.costs[1], this.end - started];
  }
}
