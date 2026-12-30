import type { AccessTargetRef } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import type {
  AccessGrantTarget,
  CommerceReadGrantScope,
} from "../authorization/access-grants/types";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";

type CommerceCommandTarget = Variant<AccessGrantTarget, "commerce_command">;
type CommerceProviderTarget = Variant<AccessGrantTarget, "provider_resource">;

export type PublishedCommerceTarget =
  | Readonly<{
      kind: "list_entry";
      target: CommerceCommandTarget;
      providerTarget: CommerceProviderTarget;
      targetRef: AccessTargetRef;
      label: string;
      detail: "Published commerce list entry";
    }>
  | Readonly<{
      kind: "product";
      target?: never;
      providerTarget: CommerceProviderTarget;
      targetRef: AccessTargetRef;
      label: string;
      detail: "Kiji Checkout product";
    }>;

export type CommerceGrantEntityTypeId = Variant<
  CommerceReadGrantScope,
  "entity_type"
>["entityTypeId"];

type CommerceGrantListId = Variant<
  CommerceReadGrantScope,
  "commerce_list"
>["listId"];

export type CommerceAccessTargets = Readonly<{
  listPublishedTargets(
    input: Readonly<{ env: Env; organisationId: OrganisationId }>,
  ): Promise<Result<readonly PublishedCommerceTarget[], "unavailable">>;
  resolvePublishedTarget(
    input: Readonly<{
      env: Env;
      organisationId: OrganisationId;
      targetRef: AccessTargetRef;
    }>,
  ): Promise<Result<PublishedCommerceTarget, "unavailable" | "not_found">>;
  parseEntityTypeId(raw: unknown): CommerceGrantEntityTypeId | null;
  parseListReadId(listId: string): CommerceGrantListId | null;
}>;

export const commerceAccessTargets = definePort<CommerceAccessTargets>(
  "commerce_access_targets",
);
