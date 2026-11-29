// How the E2E suite is split over the shards of CI. Vitest splits by a hash of
// the file name: on 28 November 2026 one of four shards got 19 minutes of tests
// and one got 7. This sequencer gives each file to the shard with the least
// work so far, the longest files first. Each shard computes the same split.
import type { TestSpecification } from "vitest/node";
import { BaseSequencer } from "vitest/node";

/**
 * The seconds of each file that took 20 s or more in CI run 46150228323. An old
 * number makes the shards less equal and changes nothing else.
 */
const LONG_FILE_SECONDS: ReadonlyMap<string, number> = new Map([
  ["mail-inbox.test.ts", 249],
  ["bake-faults.test.ts", 217],
  ["inventory-operations.test.ts", 155],
  ["bake-pause.test.ts", 145],
  ["bakery-agent-canvas.test.ts", 114],
  ["bake-cafe-day.test.ts", 112],
  ["portal-chat-finalization.test.ts", 95],
  ["costs-and-margins.test.ts", 59],
  ["remote-mcp.test.ts", 47],
  ["pi-sdk-actor.test.ts", 42],
  ["session-quarantine-end.test.ts", 37],
  ["regional-onboarding.test.ts", 34],
  ["order-queue.test.ts", 34],
  ["bake-approval-gate.test.ts", 34],
  ["collaboration-drafts.test.ts", 32],
  ["slack-streamed-answer.test.ts", 31],
  ["organisation-case-context-collection-placement.test.ts", 31],
  ["chat-agent-order-lifecycle.test.ts", 29],
  ["bake-run.test.ts", 28],
  ["bake-shadow.test.ts", 27],
  ["slack-commerce-approval.test.ts", 26],
  ["durable-codemode-faults.test.ts", 26],
  ["cobot-gateway.test.ts", 25],
  ["mail-operational-placement.test.ts", 24],
  ["chat-fork-connected.test.ts", 23],
  ["projects.test.ts", 21],
]);
/** The mean of the other files of that run. */
const OTHER_FILE_SECONDS = 4;
/** The start of one file: its workerd and the modules of the Worker. */
const FILE_START_SECONDS = 3;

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
    seconds:
      FILE_START_SECONDS + (LONG_FILE_SECONDS.get(name) ?? OTHER_FILE_SECONDS),
  };
}

function longestFirst(left: WeighedFile, right: WeighedFile): number {
  return (
    right.seconds - left.seconds ||
    (left.name < right.name ? -1 : Number(left.name > right.name))
  );
}
