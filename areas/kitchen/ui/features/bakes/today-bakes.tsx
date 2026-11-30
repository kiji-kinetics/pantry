import {
  usePagePhotos,
  type ProductPhotoIndex,
} from "@purin-labs/ui/product-photos";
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
import { runStateWords } from "./run-words";

/**
 * The Bake block of the Today page: each fresh product with a stock level,
 * and how many pieces to bake now. A product that a person bakes by hand shows
 * the number of the Platform, and "Bake" opens the Bakes page, which records
 * the bake. A product with an open proposal shows its quantity, and a person
 * who may decide approves it here, as "Approve bake" does on the Bakes page.
 * The label is "Start" only where an approval sends the bake to the oven; in
 * shadow mode it is "Approve". A product whose counted stock is at its level
 * reads as a quiet row.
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
  const photos = usePagePhotos();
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
      content={bakeContent(loaded, bakesHref, approval, photos)}
      empty="No product has a stock level."
      emptyAction={{ label: "Set stock levels", to: bakesHref }}
    />
  );
}

function bakeContent(
  loaded: ReturnType<typeof useLatestRead<BakeBoard>>["read"],
  bakesHref: string,
  approval: Approval,
  photos: ProductPhotoIndex,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  return {
    kind: "ready",
    rows: bakeRows(loaded.value, bakesHref, approval, photos),
  };
}

/** The rows with something to do come first, in the order of the levels. */
function bakeRows(
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
  photos: ProductPhotoIndex,
): readonly WorkListRow[] {
  const active = new Map<string, BakeProposalView>();
  for (const proposal of board.proposals) {
    if (proposal.state === "open" || proposal.state === "approved")
      active.set(proposal.inventoryItemId, proposal);
  }
  const rows = board.levels.map((level) => {
    const proposal = active.get(level.inventoryItemId);
    const row =
      proposal === undefined
        ? levelRow(level, bakesHref)
        : proposalRow(proposal, board, bakesHref, approval);
    return { ...row, image: photos.byInventoryItem.get(level.inventoryItemId) };
  });
  return [
    ...rows.filter((row) => !row.quiet),
    ...rows.filter((row) => row.quiet),
  ];
}

/**
 * A product with no active proposal. Only a counted stock at its level means
 * that there is nothing to bake. A proposal opens on the first fall below the
 * level, so a stock can be low with none, for example after a rejection.
 */
function levelRow(level: BakeStockLevelView, bakesHref: string): WorkListRow {
  const counter = level.counterPieces;
  const toBake = level.toBakePieces;
  const byHand = level.workflowId === null;
  const enough = toBake === 0;
  const stock =
    counter === null
      ? "The counter stock is not counted."
      : `${counter} on the counter, level ${level.levelPieces}`;
  return {
    id: level.inventoryItemId,
    title: level.productName,
    note:
      toBake === null || enough || byHand
        ? stock
        : `${stock}. No bake is proposed.`,
    amount: enough ? "0" : byHand ? (toBake?.toString() ?? null) : null,
    quiet: enough,
    action: enough
      ? null
      : {
          kind: "open",
          label: byHand && toBake !== null ? "Bake" : "Open",
          to: bakesHref,
        },
    problem: null,
  };
}

function proposalRow(
  proposal: BakeProposalView,
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
): WorkListRow {
  const row: WorkListRow = {
    id: proposal.inventoryItemId,
    title: proposal.productName,
    note: null,
    amount: String(proposal.quantityPieces),
    quiet: false,
    action: { kind: "open", label: "Open", to: bakesHref },
    problem: null,
  };
  if (proposal.state === "approved")
    return { ...row, note: approvedNote(proposal, board) };
  if (proposal.oven === null)
    return { ...row, note: `No oven at ${proposal.kitchenLocation}.` };
  // A location with no authority of its own is in shadow mode.
  const bakes = board.authority.some(
    (item) =>
      item.kitchenLocation === proposal.kitchenLocation &&
      item.mode === "approval",
  );
  const stock = `${proposal.stockAvailable} on the counter, level ${proposal.stockLevel}`;
  const note = bakes ? stock : `${stock}. Shadow mode: the oven gets nothing.`;
  if (!board.access.mayDecide) return { ...row, note };
  const state = approval.state(proposal.proposalId);
  return {
    ...row,
    note,
    action: {
      kind: "write",
      label: bakes ? "Start" : "Approve",
      busy: state.kind === "running",
      run: () => void approval.run(proposal.proposalId, null),
    },
    problem: state.kind === "failed" ? refusalText(state.error) : null,
  };
}

/** What became of an approved proposal. An approval alone is not a bake. */
function approvedNote(proposal: BakeProposalView, board: BakeBoard): string {
  const run = board.runs.find(
    (item) => item.proposalId === proposal.proposalId,
  );
  if (run === undefined) return "Approved. No run yet.";
  const name = run.mode === "shadow" ? "Shadow run" : "Bake run";
  const words = `${name}: ${runStateWords(run).toLowerCase()}.`;
  return run.problem === null ? words : `${words} ${run.problem.message}`;
}
