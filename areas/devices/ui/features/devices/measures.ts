import type { DeviceActivity } from "@kiji-kinetics/control-api";

type Sample = DeviceActivity["samples"][number];

export type Measure = Readonly<{
  name: string;
  unit: string;
  latest: Sample;
  points: readonly Sample[];
}>;

export function measuresOf(samples: readonly Sample[]): readonly Measure[] {
  const byName = new Map<string, Sample[]>();
  for (const sample of samples)
    byName.set(sample.name, [sample, ...(byName.get(sample.name) ?? [])]);
  return [...byName].flatMap(([name, points]) => {
    const latest = points[points.length - 1];
    return latest === undefined
      ? []
      : [{ name, unit: latest.unit, latest, points }];
  });
}
