import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { listAccessGrants } from "../../data/access-grants";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { RequestableEntityTypeRead } from "../requestable-capabilities";
import { commerceGrantSelection } from "./commerce-grant-selection";
import type { AccessGrant } from "./types";

export type EntityTypeReadAudience =
  "conversation" | "requester" | OrganisationReadRole;

export type OrganisationReadRole = "owner" | "admin" | "operator" | "viewer";

const EVERY_ROLE: readonly OrganisationReadRole[] = [
  "owner",
  "admin",
  "operator",
  "viewer",
];

export type MissingEntityTypeRead = Readonly<{
  read: RequestableEntityTypeRead;
  audience: EntityTypeReadAudience;
}>;

type EntityTypeReadsError = Readonly<{ code: "entity_type_reads_unavailable" }>;

export function entityTypeReadAudiences(
  authority: RequestAuthority,
  read: RequestableEntityTypeRead,
): readonly EntityTypeReadAudience[] {
  const members: readonly EntityTypeReadAudience[] =
    read === "production_requests" ? EVERY_ROLE : ["requester"];
  return authority.kind === "shared_conversation"
    ? ["conversation", ...members]
    : members;
}

export function isOrganisationReadRole(
  audience: EntityTypeReadAudience,
): audience is OrganisationReadRole {
  return audience !== "conversation" && audience !== "requester";
}

export async function missingEntityTypeReads(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    requestAuthority: RequestAuthority;
    reads: readonly RequestableEntityTypeRead[];
    causationId: string;
    now: number;
  }>,
): Promise<Result<readonly MissingEntityTypeRead[], EntityTypeReadsError>> {
  if (input.reads.length === 0) return { ok: true, value: [] };
  const [binding, grants] = await Promise.all([
    resolveCurrentOrganisationCommerceMerchantBinding({
      db: input.db,
      organisationId: input.organisationId,
    }),
    listAccessGrants({
      db: input.db,
      organisationId: input.organisationId,
      lifecycle: "active",
    }),
  ]);
  if (!binding.ok || !grants.ok) return unavailable();
  const missing: MissingEntityTypeRead[] = [];
  const selection = commerceGrantSelection.use();
  for (const read of input.reads) {
    for (const audience of entityTypeReadAudiences(
      input.requestAuthority,
      read,
    )) {
      const selected = selection.selectRequestableReadGrant({
        organisationId: String(input.organisationId),
        merchantId: String(binding.value.merchantId),
        grants: grants.value.filter(audienceGrant.bind(null, audience)),
        requestAuthority: audienceAuthority(input.requestAuthority, audience),
        causationId: input.causationId,
        read,
        now: new Date(input.now).toISOString(),
      });
      if (selected.ok) continue;
      if (selected.error.code !== "denied") return unavailable();
      missing.push({ read, audience });
    }
  }
  return { ok: true, value: missing };
}

function audienceAuthority(
  authority: RequestAuthority,
  audience: EntityTypeReadAudience,
): RequestAuthority {
  if (audience === "conversation") return authority;
  const direct: RequestAuthority =
    authority.kind === "shared_conversation"
      ? { ...authority, kind: "direct_conversation" }
      : authority;
  return isOrganisationReadRole(audience) && "role" in direct
    ? ({ ...direct, role: audience } as RequestAuthority)
    : direct;
}

function audienceGrant(
  audience: EntityTypeReadAudience,
  grant: AccessGrant,
): boolean {
  if (audience === "conversation") return true;
  if (audience === "requester") return grant.subject.kind !== "conversation";
  return (
    grant.subject.kind === "organisation_role" &&
    grant.subject.role === audience
  );
}

function unavailable(): Result<never, EntityTypeReadsError> {
  return { ok: false, error: { code: "entity_type_reads_unavailable" } };
}
