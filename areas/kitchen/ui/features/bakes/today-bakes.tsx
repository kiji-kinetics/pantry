import React from "react";
import type {
  BakeBoard,
  BakeProposalView,
  BakeStockLevelView,
} from "@purin-labs/kitchen-control-api";

import {
  WorkList,
  useLatestRead,
  useMutation,
  type Mutation,
  type WorkListContent,
  type WorkListRow,
} from "@purin-labs/ui/index";
import { decideBake, readBakes, refusalText } from "./requests";

/**
 * The Bake block of the Today page: each fresh product with a stock level,
 * and how many pieces to bake now. A product with an open proposal shows its
 * quantity, and a person who may decide starts the bake here, as "Approve
 * bake" does on the Bakes page. The other products read as quiet rows.
 *
 * The block reads again each minute while the page is on screen. A closed
 * page reads nothing.
 */

const REFRESH_MS = 60_000;

type Approval = Mutation<string, null, void>;

export function TodayBakes(
  props: Readonly<{ organisationId: string; bakesHref: string }>,
): React.ReactNode {
  const { organisationId, bakesHref } = props;
  const read = React.useCallback(
    (signal: AbortSignal) => readBakes(organisationId, signal),
    [organisationId],
  );
  const { read: loaded, reload } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const approval: Approval = useMutation(
    (_input: null, idempotencyKey: string, proposalId: string) =>
      decideBake(
        organisationId,
        proposalId,
        { decision: "approve" },
        idempotencyKey,
      ),
    () => reload(),
  );
  return (
    <WorkList
      title="Bake"
      content={bakeContent(loaded, bakesHref, approval)}
      empty="No product has a stock level."
      emptyAction={{ label: "Set stock levels", to: bakesHref }}
    />
  );
}

function bakeContent(
  loaded: ReturnType<typeof useLatestRead<BakeBoard>>["read"],
  bakesHref: string,
  approval: Approval,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  return {
    kind: "ready",
    rows: bakeRows(loaded.value, bakesHref, approval),
  };
}

/** The rows with a bake to do come first, in the order of the levels. */
function bakeRows(
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
): readonly WorkListRow[] {
  const active = new Map<string, BakeProposalView>();
  for (const proposal of board.proposals) {
    if (proposal.state === "open" || proposal.state === "approved")
      active.set(proposal.inventoryItemId, proposal);
  }
  const work: WorkListRow[] = [];
  const quiet: WorkListRow[] = [];
  for (const level of board.levels) {
    const proposal = active.get(level.inventoryItemId);
    if (proposal === undefined) quiet.push(quietRow(level));
    else
      work.push(
        proposalRow(proposal, board.access.mayDecide, bakesHref, approval),
      );
  }
  return [...work, ...quiet];
}

function quietRow(level: BakeStockLevelView): WorkListRow {
  return {
    id: level.inventoryItemId,
    title: level.productName,
    note:
      level.counterPieces === null
        ? "The counter stock is not counted."
        : `${level.counterPieces} on the counter, level ${level.levelPieces}`,
    amount: "0",
    quiet: true,
    action: null,
    problem: null,
  };
}

function proposalRow(
  proposal: BakeProposalView,
  mayDecide: boolean,
  bakesHref: string,
  approval: Approval,
): WorkListRow {
  const base = {
    id: proposal.inventoryItemId,
    title: proposal.productName,
    amount: String(proposal.quantityPieces),
    quiet: false,
  };
  const open = { kind: "open", label: "Open", to: bakesHref } as const;
  if (proposal.state === "approved")
    return { ...base, note: "The bake runs.", action: open, problem: null };
  if (proposal.oven === null)
    return {
      ...base,
      note: `No oven at ${proposal.kitchenLocation}.`,
      action: open,
      problem: null,
    };
  const state = approval.state(proposal.proposalId);
  return {
    ...base,
    note: `${proposal.stockAvailable} on the counter, level ${proposal.stockLevel}`,
    action: mayDecide
      ? {
          kind: "write",
          label: "Start",
          busy: state.kind === "running",
          run: () => void approval.run(proposal.proposalId, null),
        }
      : open,
    problem: state.kind === "failed" ? refusalText(state.error) : null,
  };
}
