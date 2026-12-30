export type Spring = {
  readonly duration: number;
  readonly bounce: number;
};

function springStep(spring: Spring, elapsed: number): number {
  if (elapsed <= 0) return 0;
  const omega = (2 * Math.PI) / spring.duration;
  const zeta = 1 - spring.bounce;
  if (zeta >= 1) return 1 - Math.exp(-omega * elapsed) * (1 + omega * elapsed);
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return (
    1 -
    Math.exp(-zeta * omega * elapsed) *
      (Math.cos(damped * elapsed) +
        ((zeta * omega) / damped) * Math.sin(damped * elapsed))
  );
}

function springSettleTime(spring: Spring): number {
  const omega = (2 * Math.PI) / spring.duration;
  const zeta = 1 - spring.bounce;
  if (zeta >= 1) return 9.23 / omega;
  return Math.log(1 / (0.001 * Math.sqrt(1 - zeta * zeta))) / (zeta * omega);
}

type Response = {
  readonly start: number;
  readonly delta: number;
  readonly spring: Spring;
};

export class SpringValue {
  private base: number;
  private responses: Response[] = [];

  constructor(value: number) {
    this.base = value;
  }

  get target(): number {
    return this.responses.reduce(addDelta, this.base);
  }

  set(target: number, now: number, spring: Spring): void {
    const delta = target - this.target;
    if (delta !== 0) this.responses.push({ start: now, delta, spring });
  }

  jump(target: number): void {
    this.base = target;
    this.responses = [];
  }

  value(now: number): number {
    let value = this.base;
    for (const response of this.responses)
      value += response.delta * springStep(response.spring, now - response.start);
    return value;
  }

  settle(now: number): boolean {
    const moving: Response[] = [];
    for (const response of this.responses) {
      if (now - response.start < springSettleTime(response.spring))
        moving.push(response);
      else this.base += response.delta;
    }
    this.responses = moving;
    return moving.length > 0;
  }
}

function addDelta(total: number, response: Response): number {
  return total + response.delta;
}
