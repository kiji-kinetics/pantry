import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { BakeryBrowserBinding } from "@kiji-kinetics/bakery-model/bakery-context";
import type {
  BakerySurfaceEffectV1,
  BakerySurfaceReceiptV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";

export type BakerySurfaceTimelineEvent = Readonly<{
  sequence: number;
  requestId: string;
  sessionId: string;
  turnId: string;
  createdAt: number;
  effect: BakerySurfaceEffectV1;
  terminal:
    | Readonly<{ kind: "started" }>
    | Readonly<{ kind: "settled"; receipt: BakerySurfaceReceiptV1 }>
    | Readonly<{ kind: "indeterminate" }>;
}>;

export type PendingBakerySurfaceEffect = Readonly<{
  effect: BakerySurfaceEffectV1;
}>;

export type BakerySurfaceReads = Readonly<{
  listPendingEffects(input: {
    readonly db: OrganisationDatabase;
    readonly organisationId: OrganisationId;
    readonly userId: string;
    readonly browserBinding: BakeryBrowserBinding;
    readonly now?: number;
  }): Promise<readonly PendingBakerySurfaceEffect[]>;
  listTimelineEvents(input: {
    readonly db: OrganisationDatabase;
    readonly organisationId: OrganisationId;
    readonly userId: string;
    readonly requestIds: readonly string[];
    readonly afterSequence: number;
  }): Promise<readonly BakerySurfaceTimelineEvent[]>;
  readDeliveryTarget(input: {
    readonly db: OrganisationDatabase;
    readonly organisationId: OrganisationId;
    readonly userId: string;
    readonly effectId: string;
  }): Promise<{ readonly sessionId: string } | null>;
}>;

export const bakerySurfaceReads = definePort<BakerySurfaceReads>(
  "bakery_surface_reads",
);
