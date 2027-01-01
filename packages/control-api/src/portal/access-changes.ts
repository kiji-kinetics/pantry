import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { oneOf, textLimit } from "@kiji-kinetics/contract-schema";
import type { AccessSubjectRef } from "@kiji-kinetics/contracts";
import { PERMISSION_LIST_READS } from "../permission-list-reads.ts";
import type { AccessGrantTargetSelection } from "./access-models.ts";

const strict = { additionalProperties: false } as const;
const CAPABILITY_ID = Type.String({ pattern: "^[a-z][a-z0-9_.]{1,119}$" });
const REVISION = Type.Integer({
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
});
const INTEGRATION_REF = Type.String({ pattern: "^integration:[!-~]{1,240}$" });
const TARGET_REF = Type.Object(
  {
    targetRefId: Type.String({ pattern: "^target_[0-9a-f]{32}$" }),
    revision: REVISION,
  },
  strict,
);

export const ACCESS_CHANGE_MAXIMUM = 40;

const accessHolderSchema = Type.Union([
  Type.Object(
    { role: oneOf(["owner", "admin", "operator", "viewer"]) },
    strict,
  ),
  Type.Object(
    { personId: Type.String({ pattern: "^person_[A-Za-z0-9_-]{1,120}$" }) },
    strict,
  ),
  Type.Object(
    {
      subjectRefId: Type.String({ pattern: "^subject_[0-9a-f]{32}$" }),
      revision: REVISION,
    },
    strict,
  ),
]);

const accessPlaceSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("commerce_entity_type"),
      entityTypeId: Type.Object(
        {
          origin: oneOf(["system", "custom"]),
          typeId: Type.String({ pattern: "^[!-~]{1,256}$" }),
        },
        strict,
      ),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("commerce_list"),
      listId: oneOf(PERMISSION_LIST_READS),
    },
    strict,
  ),
  Type.Object(
    { kind: Type.Literal("existing_target"), targetRef: TARGET_REF },
    strict,
  ),
  Type.Object(
    { kind: Type.Literal("published_commerce_target"), targetRef: TARGET_REF },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("provider_resource"),
      integrationRef: INTEGRATION_REF,
      resourceRef: Type.String({ pattern: "^provider_resource:[!-~]{1,238}$" }),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("file_resource"),
      integrationRef: INTEGRATION_REF,
      scope: Type.Object(
        {
          kind: Type.Literal("gdrive_file"),
          providerFileId: textLimit(
            Type.String({ pattern: "\\S", maxLength: 300 }),
          ),
          name: textLimit(Type.String({ pattern: "\\S", maxLength: 500 })),
        },
        strict,
      ),
    },
    strict,
  ),
]);

export const accessChangeSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("mode"),
      capabilityId: CAPABILITY_ID,
      mode: oneOf(["enabled", "approval_required", "disabled"]),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("grant"),
      capabilityId: CAPABILITY_ID,
      holder: accessHolderSchema,
      target: Type.Optional(accessPlaceSchema),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("revoke"),
      grantId: Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,256}$" }),
    },
    strict,
  ),
]);

export type AccessHolder = Static<typeof accessHolderSchema>;
export type AccessPlace = Static<typeof accessPlaceSchema>;
export type AccessChangeRequest = Static<typeof accessChangeSchema>;

export function parseAccessChangeRequest(
  raw: unknown,
): AccessChangeRequest | null {
  return Value.Check(accessChangeSchema, raw) ? raw : null;
}

export function accessGrantRequest({
  subjectRef: { subjectRefId, revision },
  target: {
    kind,
    capabilityRef: { capabilityId },
    ...place
  },
}: Readonly<{
  subjectRef: AccessSubjectRef;
  target: AccessGrantTargetSelection;
}>): AccessChangeRequest {
  const grant = {
    kind: "grant",
    capabilityId,
    holder: { subjectRefId, revision },
  } as const;
  return kind === "platform"
    ? grant
    : { ...grant, target: { kind, ...place } as AccessPlace };
}
