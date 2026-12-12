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
import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COSTS_CHAIN_MESSAGES } from "./costs-chain-messages";
import { COSTS_MESSAGES } from "./costs-messages";
import type { CostsSheetPresence, CostsSheetView } from "./costs-sheet-client";

/*
 * The people of the Costs & margins workbook. The parts are those of the
 * multiplayer module (`sheet-presence.tsx`, Plan 111); this file holds what
 * only Costs knows: the sheet of a cell key, the name of each place, and the
 * heading row. The sheets of the workbook take the parts from here.
 */
export {
  SheetCellPeerTag,
  SheetPointers,
  SheetTabPeers,
  sheetPeerCellStyle,
} from "@kiji-kinetics/collaboration/portal/sheet-presence";
export {
  SheetFollower,
  SheetFollowFrame,
} from "@kiji-kinetics/collaboration/portal/sheet-follow";

/** The other people and the agents of the workbook, by cell and by sheet. */
export type CostsPresenceIndex = SheetPresence<CostsSheetTab>;

export function buildCostsPresence(
  participants: readonly CostsSheetPresence[],
  agents: readonly CollaborationAgentActivity[],
): CostsPresenceIndex {
  return buildSheetPresence(participants, agents, costsSheetOfCell);
}

/** The people on the sheets of one stage, each person one time. */
export function costsStagePeers(
  presence: CostsPresenceIndex,
  tabs: readonly CostsSheetTab[],
): readonly SheetPeer[] {
  const peers = tabs.flatMap((tab) => sheetPeers(presence, tab));
  return peers.filter(
    (peer, at) => peers.findIndex((other) => other.id === peer.id) === at,
  );
}

/** The sheet of a cell key, for the cell that an agent edits. */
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

/**
 * The sheet actions in the page heading row: the people in the workbook and
 * the state of its connection, then the actions of the page.
 */
export function CostsPresenceBar(
  props: Readonly<{
    view: CostsSheetView;
    presence: CostsPresenceIndex;
    unsavedCount?: number;
    onJumpToTab: (sheet: CostsSheetTab) => void;
    /** Whom the page follows (Plan 111, phase 4). */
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
          // Where a person is: the stage, and the view when the stage has
          // more than one.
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
            props.onJumpToTab(participant.selection.sheet);
        }}
        follower={props.follower}
        onRetry={props.onRetry}
      />
      {props.actions}
    </div>
  );
}
