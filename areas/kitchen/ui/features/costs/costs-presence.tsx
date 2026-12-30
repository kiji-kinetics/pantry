import React from "react";
import type { CollaborationAgentActivity } from "@kiji-kinetics/collaboration";
import {
  SheetPeople,
  buildSheetPresence,
  sheetPeers,
  type SheetPeer,
  type SheetPresence,
} from "@kiji-kinetics/collaboration/portal/sheet-presence";
import type { SheetFollower } from "@kiji-kinetics/collaboration/portal/sheet-follow";
import {
  parseRecipeInputCellKey,
  type CostsSheetSelection,
  type CostsSheetTab,
} from "@kiji-kinetics/costs-sheet-crdt";
import type { CostsOverview } from "@kiji-kinetics/kitchen-control-api";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COSTS_CHAIN_MESSAGES } from "./costs-chain-messages";
import { COSTS_MESSAGES } from "./costs-messages";
import type { CostsSheetPresence, CostsSheetView } from "./costs-sheet-client";

export {
  SheetCellPeerTag,
  SheetPointers,
  SheetTabPeers,
  sheetPeerCellStyle,
} from "@kiji-kinetics/collaboration/portal/sheet-presence";
export {
  revealSheetCell,
  SheetFollower,
  SheetFollowFrame,
} from "@kiji-kinetics/collaboration/portal/sheet-follow";

export type CostsPresenceIndex = SheetPresence<CostsSheetTab>;

export function buildCostsPresence(
  participants: readonly CostsSheetPresence[],
  agents: readonly CollaborationAgentActivity[],
): CostsPresenceIndex {
  return buildSheetPresence(participants, agents, costsSheetOfCell);
}

export function costsStagePeers(
  presence: CostsPresenceIndex,
  tabs: readonly CostsSheetTab[],
): readonly SheetPeer[] {
  const peers = tabs.flatMap((tab) => sheetPeers(presence, tab));
  return peers.filter(
    (peer, at) => peers.findIndex((other) => other.id === peer.id) === at,
  );
}

function costsSheetOfCell(cellKey: string): CostsSheetTab | null {
  if (cellKey.startsWith("supply:")) return "supplies";
  if (cellKey.startsWith("recipe:")) return "recipes";
  if (cellKey.startsWith("product:") && cellKey.endsWith(":sensitivity"))
    return "pricing";
  if (cellKey.startsWith("actuals:")) return "actuals";
  if (cellKey.startsWith("forecast:")) return "forecast";
  if (cellKey.startsWith("product:") && /:day:[0-6]$/u.test(cellKey))
    return "weekly";
  if (cellKey.startsWith("product:")) return "margins";
  return null;
}

export type CostsPlace = Readonly<{
  sheet: CostsSheetTab;
  productId?: string;
  supplyItemId?: string;
  lotsOpen: boolean;
}>;

export function costsPlace(
  overview: CostsOverview,
  selection: CostsSheetSelection,
): CostsPlace {
  const cellKey = selection.cellKey;
  const recipe = cellKey === null ? null : parseRecipeInputCellKey(cellKey);
  if (recipe !== null) {
    const product = overview.products.find(
      (each) => each.recipeId === recipe.recipeId,
    );
    return {
      sheet: selection.sheet,
      lotsOpen: false,
      ...(product === undefined ? {} : { productId: product.productId }),
    };
  }
  const lotId =
    cellKey === null ? null : (/^lot:(.+):[^:]+$/u.exec(cellKey)?.[1] ?? null);
  const lot =
    lotId === null
      ? undefined
      : (overview.lots ?? []).find((each) => each.id === lotId);
  if (lot !== undefined)
    return {
      sheet: "supplies",
      supplyItemId: lot.inventoryItemId,
      lotsOpen: true,
    };
  const bulk =
    /^supply:(.+):(?:bulkMin7dQuantity|bulkPackQuantity|bulkPackPriceMajor)$/u.exec(
      cellKey ?? "",
    )?.[1];
  if (bulk !== undefined)
    return { sheet: "supplies", supplyItemId: bulk, lotsOpen: true };
  return { sheet: selection.sheet, lotsOpen: false };
}

export function CostsPresenceBar(
  props: Readonly<{
    view: CostsSheetView;
    presence: CostsPresenceIndex;
    unsavedCount?: number;
    onJump: (selection: CostsSheetSelection) => void;
    follower: SheetFollower;
    onRetry: () => void;
    actions?: React.ReactNode;
  }>,
): React.ReactNode {
  const { view } = props;
  const text = useMessages(COSTS_MESSAGES);
  const chain = useMessages(COSTS_CHAIN_MESSAGES);
  return (
    <div
      className="costs-header-actions"
      role="region"
      aria-label={text.presence.region}
    >
      <SheetPeople
        status={{
          kind: view.kind,
          access: view.access,
          message: view.kind === "failed" ? view.message : undefined,
          canRetry: view.kind === "failed" && view.recovery === "retry",
        }}
        participants={view.participants}
        agents={view.agents}
        colorBySession={props.presence.colorBySession}
        unsavedCount={props.unsavedCount}
        placeLabel={(selection) => {
          switch (selection.sheet) {
            case "supplies":
              return chain.stages.ingredients;
            case "recipes":
              return chain.stages.recipes;
            case "margins":
            case "weekly":
            case "pricing":
              return text.withView(
                chain.stages.prices,
                chain.view[selection.sheet],
              );
            case "actuals":
            case "forecast":
              return text.withView(
                chain.stages.profit,
                chain.view[selection.sheet],
              );
          }
        }}
        onJump={(participant) => {
          if (participant.selection !== null)
            props.onJump(participant.selection);
        }}
        follower={props.follower}
        onRetry={props.onRetry}
      />
      {props.actions}
    </div>
  );
}
