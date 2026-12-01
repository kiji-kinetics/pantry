// The types of the commerce methods of the Organisation actor.
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationCommandFailure } from "@kiji-kinetics/tenancy/actors/organisation/types";
import type { CafeCommerceAcceptanceFaultRecord } from "@kiji-kinetics/area-commerce-contract/server/types";
import type {
  ApplyCommerceDeliveryInput,
  CommerceSystemStorageAuthority,
} from "@kiji-kinetics/area-commerce-contract/server/commerce-projection";
import type {
  CommerceBoardDragPreview,
  CommerceBoardPresenceEntry,
  CommerceBoardPresenceSelection,
} from "@kiji-kinetics/commerce-control-api";

export type CafeCommerceAcceptanceFaultConsumption =
  | Readonly<{ kind: "inactive" }>
  | Readonly<{
      kind: "consumed";
      fault: CafeCommerceAcceptanceFaultRecord;
    }>;

export type OrganisationApplyCommerceDeliveryInput =
  ApplyCommerceDeliveryInput & {
    readonly commerceSystem: CommerceSystemStorageAuthority;
  };

export type CommerceBoardPresenceUpdate = Readonly<{
  organisationId: OrganisationId;
  userId: string;
  displayName: string;
  resourceKey: string;
  selection: CommerceBoardPresenceSelection;
  dragPreview: CommerceBoardDragPreview;
  now: number;
}>;

export type CommerceBoardPresenceRead = Readonly<{
  organisationId: OrganisationId;
  resourceKey: string;
  now: number;
}>;

/**
 * The RPC methods of the Organisation Actor that the commerce board route
 * calls for the presence of the people on one resource. `OrganisationDO`,
 * the class of the Worker, implements them.
 */
export interface OrganisationBoardPresenceRpc {
  readCommerceBoardPresence(
    input: CommerceBoardPresenceRead,
  ): Promise<
    Result<readonly CommerceBoardPresenceEntry[], OrganisationCommandFailure>
  >;
  updateCommerceBoardPresence(
    input: CommerceBoardPresenceUpdate,
  ): Promise<
    Result<readonly CommerceBoardPresenceEntry[], OrganisationCommandFailure>
  >;
}
