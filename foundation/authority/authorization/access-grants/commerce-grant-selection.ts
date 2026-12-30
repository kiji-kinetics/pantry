import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { ProjectReference } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { RequestableEntityTypeRead } from "../requestable-capabilities";
import type { AccessGrant } from "./types";

type CommerceGrantSelectionInput = Readonly<{
  organisationId: string;
  merchantId: string;
  grants: readonly AccessGrant[];
  requestAuthority: RequestAuthority;
  causationId: string;
  now: string;
}>;

export type CommerceGrantSelectionError = Readonly<{
  code: "denied" | "unavailable";
}>;

export type CommerceGrantSelection = Readonly<{
  selectRequestableReadGrant(
    input: CommerceGrantSelectionInput &
      Readonly<{ read: RequestableEntityTypeRead }>,
  ): Result<AccessGrant, CommerceGrantSelectionError>;
  selectRecordGrant(
    input: CommerceGrantSelectionInput &
      Readonly<{
        recordType: Variant<ProjectReference, "commerce_record">["type"];
        recordId: string;
      }>,
  ): Result<AccessGrant, CommerceGrantSelectionError>;
}>;

export const commerceGrantSelection = definePort<CommerceGrantSelection>(
  "commerce_grant_selection",
);
