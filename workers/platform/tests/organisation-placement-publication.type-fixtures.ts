import type { ActorRelocationId } from "@kiji-kinetics/actor-runtime/actors/actor-relocation";
import type { ActorRestoreId } from "@kiji-kinetics/actor-runtime/actors/actor-restore";
import type { OrganisationPlacementPublication } from "@kiji-kinetics/tenancy/data/organisation-placement";

declare const relocationId: ActorRelocationId;
declare const restoreId: ActorRestoreId;
declare const restore: { readonly operationId: ActorRestoreId };

({
  kind: "relocation",
  operationId: relocationId,
}) satisfies OrganisationPlacementPublication;
({
  kind: "restore",
  operationId: restoreId,
}) satisfies OrganisationPlacementPublication;

// @ts-expect-error A relocation cannot publish a restore journal.
const invalidRelocation: OrganisationPlacementPublication = {
  kind: "relocation",
  operationId: restoreId,
};
// @ts-expect-error Spreading restore identity cannot create relocation authority.
({ ...restore, kind: "relocation" }) satisfies OrganisationPlacementPublication;
// @ts-expect-error Publication always requires an operation identity.
({ kind: "restore" }) satisfies OrganisationPlacementPublication;
