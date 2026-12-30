import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";

export type UnitTestEnv = Omit<Env, "DB"> & { DB: SingleDatabase };

export function platformEnv(
  bindings: Readonly<{ [K in keyof Env]?: unknown }>,
): UnitTestEnv {
  return bindings as UnitTestEnv;
}

export function testExecutionContext(
  overrides: Partial<ExecutionContext> = {},
): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
    ...overrides,
  } as ExecutionContext;
}
