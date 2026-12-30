import type { Env } from "@kiji-kinetics/kernel/env";

export const RETRY_AFTER_LIMIT = { "Retry-After": "60" } as const;

export async function withinCallLimit(
  env: Pick<Env, "OUTSIDE_APP_CALLS">,
  caller: string,
): Promise<boolean> {
  return (await env.OUTSIDE_APP_CALLS.limit({ key: caller })).success;
}
