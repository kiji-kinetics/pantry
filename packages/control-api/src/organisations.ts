import { isNonEmptyString, isRecord } from "@kiji-kinetics/std";

export type ControlMembershipAvailability = "complete" | "incomplete";

export function parseControlMembershipAvailability(
  value: unknown,
): ControlMembershipAvailability {
  if (value === "complete" || value === "incomplete") return value;
  throw new Error("Invalid membership availability");
}

export type OrganisationCreationRequest = Readonly<{
  operationId: string;
  name: string;
  purpose?: "test";
}>;

export const ORGANISATION_NAME_MIN = 2;
export const ORGANISATION_NAME_MAX = 120;

export function readOrganisationName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length < ORGANISATION_NAME_MIN ||
    name.length > ORGANISATION_NAME_MAX
    ? null
    : name;
}

const OPERATION_ID = /^[A-Za-z0-9_-]{8,128}$/u;

export function readOrganisationCreationRequest(
  value: unknown,
): OrganisationCreationRequest | null {
  if (
    !isRecord(value) ||
    typeof value.operationId !== "string" ||
    !OPERATION_ID.test(value.operationId) ||
    (value.purpose !== undefined && value.purpose !== "test")
  )
    return null;
  const name = readOrganisationName(value.name);
  if (name === null) return null;
  return value.purpose === "test"
    ? { operationId: value.operationId, name, purpose: "test" }
    : { operationId: value.operationId, name };
}

export type CreatedOrganisation = Readonly<{
  organisationId: string;
  organisationHandle: string;
}>;

export function parseCreatedOrganisation(
  raw: unknown,
): CreatedOrganisation | null {
  if (!isRecord(raw) || raw.ok !== true || !isRecord(raw.organisation))
    return null;
  const { organisationId, organisationHandle } = raw.organisation;
  return isNonEmptyString(organisationId) &&
    isNonEmptyString(organisationHandle)
    ? { organisationId, organisationHandle }
    : null;
}
