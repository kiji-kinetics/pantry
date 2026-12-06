import type { BakeryRunOpenReview } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type { ProductionReady, ProductionSession } from "./production-session";
import type { ProductionWorkcells } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import {
  acceptedProductionResults,
  appliedRunPatch,
  newDraftIdentity,
  productionDraftSource,
  type ProductionDraftSource,
} from "./production-draft.ts";
import {
  readyProduction,
  rehearsalSessionPatch,
} from "./scheduled-rehearsal.ts";
import type { SavedWorkspaceRun } from "./workspace-runs-api";
import type { ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

const REOPEN_TEXT = defineMessages({
  en: {
    rehearsal: "Saved rehearsal reopened paused with its accepted results.",
    converted: (notes: string) => `Saved rehearsal converted. ${notes}`,
    production: "Saved production reopened paused with its accepted results.",
  },
  ja: {
    rehearsal:
      "保存したリハーサルを、受け入れた結果とともに一時停止の状態で開き直しました。",
    converted: (notes) => `保存したリハーサルを変換しました。${notes}`,
    production:
      "保存した製造を、受け入れた結果とともに一時停止の状態で開き直しました。",
  },
});

const reviewedRun: unique symbol = Symbol("reviewed workspace run");

export type WorkspaceRunReview = Readonly<{
  [reviewedRun]: true;
  from: ProductionReady;
  draft: ProductionDraftSource | null;
  preview: ProductionReady | null;
  name: string;
  note: string;
  presentation: ProductionSession["presentation"];
  plan: ProductionWorkcells;
  procedure: CompiledProcedure | null;
  notes: readonly string[];
  readOnly: readonly string[];
  savedRun: SavedWorkspaceRun | null;
}>;

export function prepareWorkspaceRunReview(
  input: Omit<WorkspaceRunReview, typeof reviewedRun>,
): WorkspaceRunReview {
  return {
    [reviewedRun]: true,
    from: input.from,
    draft: input.draft,
    preview: input.preview,
    name: input.name,
    note: input.note,
    presentation: input.presentation,
    plan: input.plan,
    procedure: input.procedure,
    notes: input.notes,
    readOnly: input.readOnly,
    savedRun: input.savedRun,
  };
}

export function workspaceRunReviewCurrent(
  session: ProductionSession,
  review: WorkspaceRunReview,
): boolean {
  if (
    session.data !== review.from ||
    session.preview !== review.preview ||
    session.procedure !== review.plan.procedure ||
    session.draftName !== review.name ||
    session.draftNote !== review.note ||
    session.presentation !== review.presentation
  )
    return false;
  const draft = productionDraftSource(session);
  if (draft === null || review.draft === null) return draft === review.draft;
  return (
    draft.draft === review.draft.draft &&
    draft.manualTasks === review.draft.manualTasks &&
    draft.variant === review.draft.variant &&
    draft.identity === review.draft.identity &&
    draft.sourceProcedure === review.draft.sourceProcedure
  );
}

export function workspaceRunReviewSummary(
  review: WorkspaceRunReview,
): BakeryRunOpenReview | null {
  if (
    review.savedRun === null ||
    (review.savedRun.kind !== "rehearsal" &&
      review.savedRun.kind !== "production")
  )
    return null;
  return {
    id: review.savedRun.id,
    name: review.savedRun.name,
    runKind: review.savedRun.kind,
    sourceFingerprint: review.from.plan.fingerprint,
    proposedFingerprint: review.plan.fingerprint,
    currentResults: acceptedProductionResults(review.from.plan),
    proposedResults: acceptedProductionResults(review.plan),
  };
}

export function workspaceRunReviewPatch(
  session: ProductionSession,
  review: WorkspaceRunReview,
  layout: ScheduleSpatialLayout | null,
): Partial<ProductionSession> {
  if (review.plan.procedure === "rehearsal")
    return rehearsalSessionPatch(
      session,
      review.plan,
      review.notes.length === 0
        ? REOPEN_TEXT[portalLanguage()].rehearsal
        : REOPEN_TEXT[portalLanguage()].converted(review.notes.join(" ")),
      false,
      layout,
      review.readOnly,
    );
  const patch = appliedRunPatch(
    session,
    readyProduction(review.plan, layout),
    REOPEN_TEXT[portalLanguage()].production,
  );
  return review.plan.source.kind === "local"
    ? {
        ...patch,
        sourceProcedure: review.procedure,
        identity: newDraftIdentity(),
        draftName: "",
        draftNote: PRODUCTION_TEXT[portalLanguage()].defaultNote,
      }
    : { ...patch, sourceProcedure: review.procedure };
}
