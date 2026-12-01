import type { BakeBoard } from "@kiji-kinetics/kitchen-control-api";

/** The words for the state of a bake run, on the Bakes page and on Today. */
type BakeRunFacts = Pick<BakeBoard["runs"][number], "state" | "mode">;

const RUN_STATE: Readonly<Record<BakeRunFacts["state"], string>> = {
  not_started: "Not started",
  running: "Running",
  paused: "Paused",
  held: "Held for a person",
  completed: "Baked, waits for the check",
  stopped: "Stopped",
  checked: "Checked",
};

/** A shadow run only watches, so its end is not a bake. */
export function runStateWords(run: BakeRunFacts): string {
  return run.mode === "shadow" && run.state === "completed"
    ? "Watched to the end"
    : RUN_STATE[run.state];
}
