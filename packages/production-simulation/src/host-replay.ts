import { submitCommand } from "./engine-commands.ts";
import {
  afterReplayDrive,
  afterReplayRelease,
  afterReplaySubmit,
  nextReplayAction,
  releasePause,
  replayReport,
  type ReplayCursor,
  type ReplayPlan,
  type ReplayReport,
} from "./replay.ts";
import { ok, type Result } from "./result.ts";
import type { RunState } from "./state.ts";
import type { LogicalTime } from "./time.ts";

/**
 * The replay driver of a host session: the inputs of a save of another
 * build, which run again on this build before the caller's own time applies.
 */

export type Replay = {
  readonly plan: ReplayPlan;
  cursor: ReplayCursor;
  /** Set when the replay ends. From then on the run takes commands. */
  report: ReplayReport | null;
};

/** What one drive of physics did. */
export type Turned = Readonly<{ yielded: boolean; performed: number }>;

/** The report of a replay now: the final one, or its progress. */
export function replayProgress(replay: Replay, run: RunState): ReplayReport {
  return replay.report ?? replayReport(replay.plan, replay.cursor, run, false);
}

/**
 * Applies the next inputs of the save, for at most `turns` needs of physics.
 * It returns the turns that are left. `turn` drives physics and changes
 * `state.run`; its fault ends the replay.
 */
export async function driveReplay<Fault>(
  state: { run: RunState },
  replay: Replay,
  turns: number,
  artifactsWait: () => boolean,
  turn: (until: LogicalTime, turns: number) => Promise<Result<Turned, Fault>>,
): Promise<Result<number, Fault>> {
  let remaining = turns;
  while (replay.report === null) {
    const action = nextReplayAction(replay.plan, replay.cursor, state.run);
    if (action.kind === "done") {
      replay.report = replayReport(replay.plan, replay.cursor, state.run, true);
      break;
    }
    if (action.kind === "release") {
      state.run = releasePause(state.run);
      replay.cursor = afterReplayRelease(replay.cursor);
      continue;
    }
    if (action.kind === "submit") {
      const result = submitCommand(state.run, action.command);
      state.run = result.run;
      replay.cursor = afterReplaySubmit(
        replay.plan,
        replay.cursor,
        state.run,
        result.receipt.status === "accepted" ? null : result.receipt.reason,
      );
      continue;
    }
    if (remaining <= 0 || artifactsWait()) break;
    const before = state.run;
    const turned = await turn(
      action.until,
      action.turns === "one" ? 1 : remaining,
    );
    if (!turned.ok) return turned;
    remaining -= turned.value.performed;
    replay.cursor = afterReplayDrive(replay.plan, replay.cursor, {
      yielded: turned.value.yielded,
      moved:
        turned.value.performed > 0 ||
        state.run.position.time !== before.position.time ||
        state.run.events.length !== before.events.length ||
        state.run.status.kind !== before.status.kind,
    });
  }
  return ok(remaining);
}
