import type { TestSpecification } from "vitest/node";
import { BaseSequencer } from "vitest/node";

import journeyIndex from "./e2e-journeys.json" with { type: "json" };

const LONG_FILE_SECONDS: Readonly<Record<string, number | string>> =
  journeyIndex.seconds;
const OTHER_FILE_SECONDS = 4;
const FILE_START_SECONDS = 5;

type WeighedFile = {
  readonly spec: TestSpecification;
  readonly name: string;
  readonly seconds: number;
};

export class ShardByTime extends BaseSequencer {
  override async shard(
    specs: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return specs;
    const seconds = Array.from({ length: shard.count }, () => 0);
    const own: TestSpecification[] = [];
    for (const file of specs.map(weigh).sort(longestFirst)) {
      const least = seconds.indexOf(Math.min(...seconds));
      seconds[least] = (seconds[least] ?? 0) + file.seconds;
      if (least === shard.index - 1) own.push(file.spec);
    }
    return own;
  }
}

const ALL_JOURNEYS = "tests/e2e/**/*.test.ts";

export function laneFiles(lane: string | undefined): {
  include: string[];
  exclude: string[];
} {
  const robots = journeyIndex.robots.journeys.map(
    (name) => `tests/e2e/${name}.test.ts`,
  );
  if (lane === undefined || lane === "")
    return { include: [ALL_JOURNEYS], exclude: [] };
  if (lane === "robots") return { include: robots, exclude: [] };
  if (lane === "edge") return { include: [ALL_JOURNEYS], exclude: robots };
  throw new Error(
    `PANTRY_E2E_LANE is "robots", "edge" or empty, not "${lane}".`,
  );
}

function weigh(spec: TestSpecification): WeighedFile {
  const name = spec.moduleId.split("/").at(-1) ?? spec.moduleId;
  return {
    spec,
    name,
    seconds: FILE_START_SECONDS + (longFileSeconds(name) ?? OTHER_FILE_SECONDS),
  };
}

function longestFirst(left: WeighedFile, right: WeighedFile): number {
  return (
    right.seconds - left.seconds ||
    (left.name < right.name ? -1 : Number(left.name > right.name))
  );
}

function longFileSeconds(file: string): number | undefined {
  const seconds = LONG_FILE_SECONDS[file.replace(/\.test\.ts$/u, "")];
  return typeof seconds === "number" ? seconds : undefined;
}
