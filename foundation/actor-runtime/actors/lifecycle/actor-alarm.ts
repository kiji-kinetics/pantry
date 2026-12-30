import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";

export interface AlarmReconciler {
  readonly name: string;
  nextDue(now: number): number | null;
}

type AlarmStorage = Pick<DurableObjectStorage, "setAlarm" | "deleteAlarm">;

export function nextAlarmAt(
  reconcilers: readonly AlarmReconciler[],
  now: number,
): number | null {
  let next: number | null = null;
  for (const reconciler of reconcilers) {
    const due = reconciler.nextDue(now);
    if (due !== null && (next === null || due < next)) next = due;
  }
  return next;
}

export function rearmActorAlarm(
  storage: AlarmStorage,
  reconcilers: readonly AlarmReconciler[],
  now: number = Date.now(),
): Promise<number | null> {
  return setActorAlarm(storage, nextAlarmAt(reconcilers, now), now);
}

export async function setActorAlarm(
  storage: AlarmStorage,
  next: number | null,
  now: number = Date.now(),
): Promise<number | null> {
  if (next === null) {
    await storage.deleteAlarm();
    return null;
  }
  const at = Math.max(now, next);
  await storage.setAlarm(at);
  return at;
}

export async function armAlarmBy(
  storage: Pick<DurableObjectStorage, "getAlarm" | "setAlarm">,
  at: number,
): Promise<void> {
  const current = await storage.getAlarm();
  if (current === null || current > at) await storage.setAlarm(at);
}

type AlarmStep = Readonly<{
  name: string;
  run: () => unknown;
}>;

const ALARM_RETRY_FIRST_MS = 15_000;
const ALARM_RETRY_MAX_MS = 15 * 60_000;

function alarmRetryDelay(failures: number): number {
  return Math.min(
    ALARM_RETRY_MAX_MS,
    ALARM_RETRY_FIRST_MS * 2 ** Math.max(0, Math.min(failures, 20) - 1),
  );
}

export async function runAlarmSteps(
  actor: string,
  steps: readonly AlarmStep[],
): Promise<readonly string[]> {
  const failed: string[] = [];
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      failed.push(step.name);
      traceWarn("actor.alarm_step_failed", {
        requestId: newRequestId(),
        actor,
        step: step.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return failed;
}

export async function armAlarmAfterFailedSteps(
  storage: Pick<DurableObjectStorage, "getAlarm" | "setAlarm">,
  state: { failures: number },
  failed: readonly string[],
  now: number = Date.now(),
): Promise<void> {
  if (failed.length === 0) {
    state.failures = 0;
    return;
  }
  state.failures += 1;
  await armAlarmBy(storage, now + alarmRetryDelay(state.failures));
}

export async function runAlarmStepsTogether(
  actor: string,
  steps: readonly AlarmStep[],
): Promise<readonly string[]> {
  const results = await Promise.all(
    steps.map((step) => runAlarmSteps(actor, [step])),
  );
  return results.flat();
}
