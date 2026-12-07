// Prints the start and the end of each E2E file and test in CI. Vitest's
// default reporter prints a test only when it ends, so a shard that waits
// forever names nothing: scripts/ci-stall-guard.sh stops it after 240 s of
// silence. Run 47818963736 (7 December 2026) stalled twice in shard 6 after
// costs-and-margins and square-in-commerce, and a rerun passed; with these
// lines, the last "start" before a stall names the file and the test.
import type { Reporter, TestCase, TestModule } from "vitest/node";

const started = Date.now();

function line(event: string, name: string): void {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`[e2e] ${seconds}s ${event} ${name}`);
}

function fileName(module: TestModule): string {
  return module.moduleId.split("/").at(-1) ?? module.moduleId;
}

/** @public Vitest loads it by path from `vitest.e2e.config.ts` in CI. */
export default class StartReporter implements Reporter {
  onTestModuleStart(module: TestModule): void {
    line("file start", fileName(module));
  }

  onTestCaseReady(test: TestCase): void {
    line("test start", `${fileName(test.module)} › ${test.name.slice(0, 100)}`);
  }

  onTestModuleEnd(module: TestModule): void {
    line(`file ${module.state()}`, fileName(module));
  }
}
