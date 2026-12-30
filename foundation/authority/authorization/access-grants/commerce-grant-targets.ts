import type { Variant } from "@kiji-kinetics/type-utils";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { AccessGrantTarget, CommerceReadGrantScope } from "./types";

export type CommerceGrantTargetParse<T> = Result<
  T,
  Readonly<{ field: string }>
>;

type CommerceCommandTarget = Variant<AccessGrantTarget, "commerce_command">;

export type CommerceGrantTargets = Readonly<{
  parseReadScope(
    raw: unknown,
  ): CommerceGrantTargetParse<CommerceReadGrantScope>;
  parseCommandScope(
    raw: unknown,
  ): CommerceGrantTargetParse<CommerceCommandTarget["scope"]>;
  parseCommandTarget(
    raw: unknown,
  ): CommerceGrantTargetParse<CommerceCommandTarget["target"]>;
}>;

export const commerceGrantTargets = definePort<CommerceGrantTargets>(
  "commerce_grant_targets",
);
