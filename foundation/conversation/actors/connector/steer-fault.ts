import type { Env } from "@kiji-kinetics/kernel/env";
import { faultInjectionEnabled } from "@kiji-kinetics/kernel/fault-injection-auth";

export const STEER_ANSWER_LOST_FAULT_KEY = "fault:steer_answer_lost";

export async function steerAnswerLost(
  env: Pick<Env, "PANTRY_FAULT_INJECTION_TOKEN">,
  storage: Pick<DurableObjectStorage, "get" | "delete">,
): Promise<boolean> {
  if (!faultInjectionEnabled(env.PANTRY_FAULT_INJECTION_TOKEN)) return false;
  if ((await storage.get(STEER_ANSWER_LOST_FAULT_KEY)) === undefined)
    return false;
  await storage.delete(STEER_ANSWER_LOST_FAULT_KEY);
  return true;
}
