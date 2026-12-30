export class RecipePlayback<Sample extends Readonly<{ outcome: unknown }>> {
  private step = 0;
  private end: Sample | null = null;
  private readonly sampleAt: (step: number) => Sample;

  constructor(sampleAt: (step: number) => Sample) {
    this.sampleAt = sampleAt;
  }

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

type RecipeStage<Id extends string> = Readonly<{
  id: Id;
  startS: number;
  seconds: number;
}>;

type RecipeStages<Phase extends string> = Readonly<{
  stages: readonly [RecipeStage<Phase>, ...RecipeStage<Phase>[]];
  seconds: Readonly<Record<Phase, number>>;
  endS: number;
}>;

const onMicrosecondGrid = (seconds: number) =>
  Math.round(seconds * 1_000_000) / 1_000_000;

export function recipeStages<const Phase extends string>(
  lengths: readonly [readonly [Phase, number], ...(readonly [Phase, number])[]],
): RecipeStages<Phase> {
  let startS = 0;
  const stages: RecipeStage<Phase>[] = [];
  for (const [phase, seconds] of lengths) {
    stages.push({ id: phase, startS, seconds });
    startS = onMicrosecondGrid(startS + seconds);
  }
  const [first, ...rest] = stages;
  if (first === undefined) throw new Error("A recipe has at least one stage.");
  return {
    stages: [first, ...rest],
    seconds: Object.fromEntries(
      lengths.map(([phase, seconds]) => [phase, seconds]),
    ) as Record<Phase, number>,
    endS: startS,
  };
}

type StageAt<Phase extends string> = Readonly<{
  id: Phase;
  startS: number;
  seconds: number;
  elapsedS: number;
  progress: number;
}>;

export function stageAt<Phase extends string>(
  table: RecipeStages<Phase>,
  t: number,
): StageAt<Phase> {
  let at = table.stages[0];
  for (const stage of table.stages) if (t >= stage.startS) at = stage;
  const elapsedS = t - at.startS;
  return { ...at, elapsedS, progress: elapsedS / at.seconds };
}

export function stageSpan<Phase extends string>(
  table: RecipeStages<Phase>,
  first: Phase,
  last: Phase,
): Readonly<{ startS: number; endS: number }> {
  const from = table.stages.find((stage) => stage.id === first);
  const to = table.stages.find((stage) => stage.id === last);
  if (from === undefined || to === undefined || to.startS < from.startS)
    throw new Error(`No stages from ${first} to ${last}.`);
  return {
    startS: from.startS,
    endS: onMicrosecondGrid(to.startS + to.seconds),
  };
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

type Vec3 = readonly [number, number, number];

type StandardHobModel =
  "maruzen" | "vollrath" | "panasonic-kz-ck1402" | "rinnai-rsb-150pj";

export function hobSurfaceOffsetZUp(hob: StandardHobModel): Vec3 {
  switch (hob) {
    case "maruzen":
      return [0, 0, 0.105];
    case "vollrath":
      return [0, 0.02, 0.076];
    case "panasonic-kz-ck1402":
      return [0, 0.024, 0.054];
    case "rinnai-rsb-150pj":
      return [-0.012, 0, 0.111];
  }
}

export function arcVec3(a: Vec3, b: Vec3, u: number, liftZ: number): Vec3 {
  const s = smoothstep(u);
  const p = lerpVec3(a, b, s);
  return [p[0], p[1], p[2] + Math.sin(s * Math.PI) * liftZ];
}

export function tiltPointZUp(
  origin: Vec3,
  tiltRad: number,
  localXYZ: Vec3,
): Vec3 {
  const [lx, ly, lz] = localXYZ;
  const c = Math.cos(tiltRad);
  const s = Math.sin(tiltRad);
  return [
    origin[0] + lx * c + lz * s,
    origin[1] + ly,
    origin[2] - lx * s + lz * c,
  ];
}

export function vesselOriginFromLip(
  lipWorld: Vec3,
  tiltRad: number,
  lipLocalXZ: readonly [number, number],
): Vec3 {
  const [rx, rz] = lipLocalXZ;
  const c = Math.cos(tiltRad);
  const s = Math.sin(tiltRad);
  return [
    lipWorld[0] - (rx * c + rz * s),
    lipWorld[1],
    lipWorld[2] - (-rx * s + rz * c),
  ];
}

export function tipBackedTcp(
  surfaceZUp: Vec3,
  yaw: number,
  pitch: number,
  backoffM: number,
): Vec3 {
  const cp = Math.cos(pitch);
  return [
    surfaceZUp[0] - backoffM * Math.cos(yaw) * cp,
    surfaceZUp[1] - backoffM * Math.sin(yaw) * cp,
    surfaceZUp[2] + backoffM * Math.sin(pitch),
  ];
}

export function cobotSample<H extends string>(
  toolZUp: Vec3,
  wristYawRad: number,
  wristPitchRad: number,
  wristRollRad: number,
  fingerOpeningM: number,
  holding: H,
): Readonly<{
  toolZUp: Vec3;
  wristYawRad: number;
  wristPitchRad: number;
  wristRollRad: number;
  fingerOpeningM: number;
  holding: H;
}> {
  return {
    toolZUp,
    wristYawRad: Number(wristYawRad.toFixed(4)),
    wristPitchRad: Number(wristPitchRad.toFixed(4)),
    wristRollRad: Number(wristRollRad.toFixed(4)),
    fingerOpeningM: Number(fingerOpeningM.toFixed(4)),
    holding,
  };
}
