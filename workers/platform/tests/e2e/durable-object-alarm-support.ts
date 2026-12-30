import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { expect } from "vitest";

type AlarmStub = Parameters<typeof runDurableObjectAlarm>[0];

export async function runArmedAlarm(stub: AlarmStub): Promise<void> {
  expect(
    await runDurableObjectAlarm(stub),
    "The Durable Object holds no alarm",
  ).toBe(true);
}

export async function runAlarmHandler(stub: AlarmStub): Promise<void> {
  await runInDurableObject(stub, runStoredAlarmHandler);
}

async function runStoredAlarmHandler(
  actor: DurableObject,
  state: DurableObjectState,
): Promise<void> {
  if (actor.alarm === undefined)
    throw new Error("The Durable Object has no alarm handler");
  await state.storage.deleteAlarm();
  await actor.alarm();
}
