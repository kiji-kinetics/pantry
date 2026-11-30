// How the E2E suite is split over the shards of CI. Vitest splits by a hash of
// the file name: on 28 November 2026 one of four shards got 19 minutes of tests
// and one got 7. This sequencer gives each file to the shard with the least
// work so far, the longest files first. Each shard computes the same split.
import type { TestSpecification } from "vitest/node";
import { BaseSequencer } from "vitest/node";

import journeyIndex from "./e2e-journeys.json" with { type: "json" };

/** The seconds of each long file, and the groups that scripts/ci-scope.mjs reads. */
const LONG_FILE_SECONDS: Readonly<Record<string, number | string>> =
  journeyIndex.seconds;
/** The mean of the other files of that run. */
const OTHER_FILE_SECONDS = 4;
/** The start of one file: its workerd and the modules of the Worker. */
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
