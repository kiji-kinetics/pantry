import type { Env } from "@kiji-kinetics/kernel/env";
import type { CodeModePlatformGovernorActor } from "./code-mode-platform-governor";

const GOVERNOR_OBJECT_NAME = "code-mode-platform-governor:v3";

const GOVERNOR_REGION = "apac-ne" satisfies DurableObjectLocationHint;

export function codeModePlatformGovernor(
  env: Pick<Env, "CODE_MODE_PLATFORM_GOVERNOR_ACTOR">,
): DurableObjectStub<CodeModePlatformGovernorActor> {
  const namespace = env.CODE_MODE_PLATFORM_GOVERNOR_ACTOR;
  return namespace.get(namespace.idFromName(GOVERNOR_OBJECT_NAME), {
    locationHint: GOVERNOR_REGION,
  });
}
