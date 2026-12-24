import type { Env } from "@kiji-kinetics/kernel/env";

/** What the 429 says: the limit counts the requests of 60 seconds. */
export const RETRY_AFTER_LIMIT = { "Retry-After": "60" } as const;

/**
 * Counts one request of a connection, or one token request of a network
 * address. False: the caller had 60 of them in the last 60 seconds.
 */
export async function withinCallLimit(
  env: Pick<Env, "OUTSIDE_APP_CALLS">,
  caller: string,
): Promise<boolean> {
  return (await env.OUTSIDE_APP_CALLS.limit({ key: caller })).success;
}
