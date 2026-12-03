import { AgentCursors } from "@kiji-kinetics/collaboration/portal/agent-cursors";
import React from "react";
import { useBlocker, type Blocker } from "react-router";
import { DESCRIPTION_LIMIT } from "@kiji-kinetics/product-description-crdt";
import { DescriptionDraftClient, type DescriptionDraftView } from "./client";
import { DraftParticipants, DraftPresenceOverlay, DraftMousePointers } from "@kiji-kinetics/collaboration/portal/draft-presence";
import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import type {
  CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { ProductDescriptionActionTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/action";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import type { PermissionRequired } from "@kiji-kinetics/control-api";
import { PermissionRequiredPrompt, permissionRequiredOf } from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "../commerce-messages";
import { DESCRIPTION_DRAFT_MESSAGES, type DescriptionDraftText } from "./description-draft-messages";

export type ProductDescriptionSnapshot = Readonly<{
  productId: string;
  title: string;
  description: string;
  revision: number;
}>;

type EditorProps = Readonly<{
  organisationId: string;
  productId: string;
  currentProductRevision: number;
  currentProduct: ProductDescriptionSnapshot | null;
  canPropose: boolean;
  actionBusy: boolean;
  actionTransport: ProductDescriptionActionTransport | undefined;
  onActionProposed: ((action: CommerceActionRecord) => void) | undefined;
  onReviewRefresh: () => void;
}>;

type DescriptionReview = Readonly<{
  productId: string;
  description: string;
  productDescription: string;
  productRevision: number;
}>;

type DescriptionReviewState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "reviewing"; review: DescriptionReview }>
  | Readonly<{ kind: "submitting"; review: DescriptionReview }>
  | Readonly<{ kind: "submitted"; review: DescriptionReview }>
  | Readonly<{ kind: "failed"; review: DescriptionReview; message: string }>
  | Readonly<{ kind: "permission"; review: DescriptionReview; permission: PermissionRequired }>;

const INITIAL_VIEW: DescriptionDraftView = { kind: "connecting", description: "", participants: [], agents: [], initialization: { kind: "uninitialized" }, readOnly: true };

export default function DescriptionEditor(props: EditorProps): React.ReactNode {
  const textarea = React.useRef<HTMLTextAreaElement>(null);
  const client = React.useRef<DescriptionDraftClient | null>(null);
  const [view, setView] = React.useState<DescriptionDraftView>(INITIAL_VIEW);
  const [reviewState, setReview] = React.useState<DescriptionReviewState>({ kind: "idle" });
  const id = React.useId();
  const language = useLanguage();
  const text = DESCRIPTION_DRAFT_MESSAGES[language].editor;
  const blocker = useBlocker(hasUnsyncedDraft.bind(null, client));
  React.useEffect(connectEditor.bind(null, props.organisationId, props.productId, textarea, client, setView), [props.organisationId, props.productId]);
  const metadata = view.initialization.kind === "initialized" ? view.initialization.metadata : null;
  const reviewable = view.kind === "synced" && !view.readOnly && props.currentProduct !== null;
  const proposalReady = props.canPropose && props.actionTransport !== undefined && props.onActionProposed !== undefined;
  const reviewedDescriptionChanged = reviewState.kind !== "idle" && reviewState.review.description !== view.description;
  return <div className="stacked-form description-draft-editor">
    <DraftMousePointers participants={view.participants} />
    <div className="description-draft-editor-header">
      <div>
        <label htmlFor={id}>{text.shared}</label>
        <p className="description-draft-editor-help" id={`${id}-help`}>{text.syncHelp}</p>
      </div>
      <div className="description-draft-editor-status">
        <span className="description-draft-sync-status" data-state={view.kind}>{connectionLabel(language, view)}</span>
        <DraftParticipants participants={view.participants} />
        <span role="status">{view.agents.map(descriptionAgentLabel.bind(null, text)).join(" · ")}</span>
      </div>
    </div>
    <div className="description-draft-textarea-wrap">
      <textarea ref={textarea} id={id} name="product-description-draft" rows={8} maxLength={DESCRIPTION_LIMIT}
      defaultValue="" readOnly={view.readOnly} aria-invalid={view.kind === "failed"}
      aria-describedby={`${id}-help ${id}-count ${id}-error`} />
      <DraftPresenceOverlay textarea={textarea} participants={view.participants} />
      <AgentCursors activities={view.agents} target="description" action={text.agentAction} labelLeft={true} />
    </div>
    <div className="description-draft-editor-footer">
      <p id={`${id}-count`}>{text.characters(view.description.length.toLocaleString(portalLocale()), DESCRIPTION_LIMIT.toLocaleString(portalLocale()))}</p>
    </div>
    <p className="description-draft-error" id={`${id}-error`}>{view.kind === "failed" ? view.message : ""}</p>
    {metadata !== null && Math.max(props.currentProductRevision, metadata.currentProductRevision) !== metadata.initializedFromProductRevision &&
      <p className="description-draft-source-warning">{text.changedAfterStart}</p>}
    {metadata?.access === "read" && view.kind !== "failed" && <p className="description-draft-source-warning">{text.viewOnly}</p>}
    <DescriptionReviewPanel
      language={language}
      state={reviewState}
      reviewable={reviewable}
      proposalReady={proposalReady}
      busy={props.actionBusy}
      reviewedDescriptionChanged={reviewedDescriptionChanged}
      onReview={beginDescriptionReview.bind(null, view, props.currentProduct, setReview)}
      onSubmit={submitDescriptionReview.bind(null, props.organisationId, props.actionTransport, props.onActionProposed, props.onReviewRefresh, setReview, reviewState)}
      onRetry={retryDescriptionReview.bind(null, props.organisationId, props.actionTransport, props.onActionProposed, props.onReviewRefresh, reviewState, setReview)}
    />
    {reviewState.kind === "permission" && <PermissionRequiredPrompt organisationId={props.organisationId} permission={reviewState.permission}
      action={text.sendForApproval} grantScope={text.grantScope} language={language}
      onAllowed={submitDescriptionReview.bind(null, props.organisationId, props.actionTransport, props.onActionProposed, props.onReviewRefresh, setReview, { kind: "reviewing", review: reviewState.review })}
      onClose={setReview.bind(null, { kind: "failed", review: reviewState.review, message: text.permissionRefused })} />}
    {blocker.state === "blocked" && <DescriptionLeaveDialog text={text} blocker={blocker} unsynced={hasUnsyncedDraft(client)} />}
  </div>;
}

function connectEditor(
  organisationId: string,
  productId: string,
  textarea: React.RefObject<HTMLTextAreaElement | null>,
  ref: React.RefObject<DescriptionDraftClient | null>,
  setView: React.Dispatch<React.SetStateAction<DescriptionDraftView>>,
): () => void {
  if (textarea.current === null) return noCleanup;
  const client = new DescriptionDraftClient(organisationId, productId, textarea.current, setView);
  ref.current = client;
  return disconnectEditor.bind(null, ref, client);
}

function disconnectEditor(ref: React.RefObject<DescriptionDraftClient | null>, client: DescriptionDraftClient): void {
  ref.current = null;
  client.dispose();
}

function hasUnsyncedDraft(ref: React.RefObject<DescriptionDraftClient | null>): boolean {
  return ref.current?.hasUnsyncedEdits() ?? false;
}

function DescriptionReviewPanel(props: Readonly<{
  language: Language;
  state: DescriptionReviewState;
  reviewable: boolean;
  proposalReady: boolean;
  busy: boolean;
  reviewedDescriptionChanged: boolean;
  onReview: () => void;
  onSubmit: () => void;
  onRetry: () => void;
}>): React.ReactNode {
  const review = props.state.kind === "idle" ? null : props.state.review;
  const submitDisabled = props.busy || props.state.kind === "submitting" || !props.proposalReady;
  const text = DESCRIPTION_DRAFT_MESSAGES[props.language];
  const words = text.editor;
  return <section className="description-draft-review" aria-labelledby="description-draft-review-title">
    <div className="description-draft-review-heading">
      <div>
        <p className="description-draft-eyebrow">{words.beforeChange}</p>
        <h4 id="description-draft-review-title">{words.reviewTitle}</h4>
      </div>
      {props.state.kind === "idle" && <button type="button" className="secondary" disabled={!props.reviewable} onClick={props.onReview}>{words.reviewDraft}</button>}
    </div>
    {props.state.kind === "idle" && <p className="description-draft-muted">{words.reviewLater}</p>}
    {review !== null && <>
      <div className="description-draft-review-grid">
        <ReviewCopy label={text.currentProduct} empty={words.noDescription} value={review.productDescription} />
        <ReviewCopy label={words.reviewedDraft} empty={words.noDescription} value={review.description} />
      </div>
      <p className="description-draft-review-revision">{words.frozen(review.productRevision)}</p>
      {props.reviewedDescriptionChanged && <p className="description-draft-source-warning">{words.changedAfterReview}</p>}
      {props.state.kind === "failed" && <p className="description-draft-error" role="alert">{props.state.message}</p>}
      {props.state.kind === "submitted" && <p className="description-draft-success" role="status">{words.proposed}</p>}
      <div className="description-draft-review-actions">
        <button type="button" className="secondary" disabled={props.state.kind === "submitting" || !props.reviewable} onClick={props.onReview}>{words.reviewAgain}</button>
        {props.state.kind === "failed"
          ? <button type="button" disabled={submitDisabled} onClick={props.onRetry}>{COMMON_MESSAGES[props.language].tryAgain}</button>
          : props.state.kind === "submitted"
            ? null
            : <button type="button" disabled={submitDisabled} onClick={props.onSubmit}>{props.state.kind === "submitting" ? words.sending : words.sendForApproval}</button>}
      </div>
      {!props.proposalReady && <p className="description-draft-muted">{words.ownersOnly}</p>}
    </>}
  </section>;
}

function ReviewCopy(props: Readonly<{ label: string; empty: string; value: string }>): React.ReactNode {
  return <div className="description-draft-review-copy">
    <p>{props.label}</p>
    <div>{props.value || props.empty}</div>
  </div>;
}

function beginDescriptionReview(
  view: DescriptionDraftView,
  product: ProductDescriptionSnapshot | null,
  setReview: React.Dispatch<React.SetStateAction<DescriptionReviewState>>,
): void {
  if (view.kind !== "synced" || view.readOnly || product === null) return;
  setReview({ kind: "reviewing", review: {
    productId: product.productId,
    description: view.description,
    productDescription: product.description,
    productRevision: product.revision,
  } });
}

function submitDescriptionReview(
  organisationId: string,
  transport: ProductDescriptionActionTransport | undefined,
  onActionProposed: ((action: CommerceActionRecord) => void) | undefined,
  onReviewRefresh: () => void,
  setReview: React.Dispatch<React.SetStateAction<DescriptionReviewState>>,
  reviewState: DescriptionReviewState,
): void {
  if (reviewState.kind !== "reviewing" && reviewState.kind !== "failed" && reviewState.kind !== "permission") return;
  if (transport === undefined || onActionProposed === undefined) return;
  const review = reviewState.review;
  setReview({ kind: "submitting", review });
  void proposeDescriptionReview(organisationId, transport, onActionProposed, onReviewRefresh, review, setReview);
}

function retryDescriptionReview(
  organisationId: string,
  transport: ProductDescriptionActionTransport | undefined,
  onActionProposed: ((action: CommerceActionRecord) => void) | undefined,
  onReviewRefresh: () => void,
  reviewState: DescriptionReviewState,
  setReview: React.Dispatch<React.SetStateAction<DescriptionReviewState>>,
): void {
  submitDescriptionReview(organisationId, transport, onActionProposed, onReviewRefresh, setReview, reviewState);
}

async function proposeDescriptionReview(
  organisationId: string,
  transport: ProductDescriptionActionTransport,
  onActionProposed: (action: CommerceActionRecord) => void,
  onReviewRefresh: () => void,
  review: DescriptionReview,
  setReview: React.Dispatch<React.SetStateAction<DescriptionReviewState>>,
): Promise<void> {
  try {
    const action = await transport.proposeAction(organisationId, {
      kind: "update_product_description",
      productId: review.productId,
      productRevision: review.productRevision,
      description: review.description,
    }, `commerce-product-description:${review.productId}:${review.productRevision}`);
    onActionProposed(action);
    setReview({ kind: "submitted", review });
  } catch (caught) {
    const permission = permissionRequiredOf(caught);
    if (permission !== null) {
      setReview({ kind: "permission", review, permission });
      return;
    }
    onReviewRefresh();
    setReview({ kind: "failed", review, message: DESCRIPTION_DRAFT_MESSAGES[portalLanguage()].editor.submissionFailed });
  }
}

function DescriptionLeaveDialog(
  props: Readonly<{
    text: DescriptionDraftText["editor"];
    blocker: VariantBy<Blocker, "state", "blocked">;
    unsynced: boolean;
  }>,
): React.ReactNode {
  const ref = React.useRef<HTMLDialogElement>(null);
  const id = React.useId();
  React.useLayoutEffect(openLeaveDialog.bind(null, ref), []);
  const text = props.text;
  return <dialog ref={ref} className="access35-dialog" aria-labelledby={id} aria-describedby={`${id}-detail`}
    onCancel={cancelDialog.bind(null, props.blocker.reset)}>
    <form method="dialog">
      <h2 id={id}>{text.leaveTitle}</h2>
      <p id={`${id}-detail`}>{props.unsynced ? text.leaveUnsynced : text.leaveSynced}</p>
      <div className="access35-dialog-actions">
        <button type="button" autoFocus onClick={props.blocker.reset}>{text.keepEditing}</button>
        <button type="button" onClick={props.blocker.proceed}>{props.unsynced ? text.leaveNow : text.leave}</button>
      </div>
    </form>
  </dialog>;
}

function openLeaveDialog(ref: React.RefObject<HTMLDialogElement | null>): () => void {
  syncDialog(ref, true);
  return syncDialog.bind(null, ref, false);
}

function noCleanup(): void {}

function connectionLabel(language: Language, view: DescriptionDraftView): string {
  const text = DESCRIPTION_DRAFT_MESSAGES[language].editor;
  switch (view.kind) {
    case "connecting": return COMMERCE_MESSAGES[language].connecting;
    case "synced": return text.synced;
    case "syncing": return text.syncing;
    case "reconnecting": return text.reconnecting;
    case "failed": return text.stopped;
    default: return assertNever(view, "Unexpected editor state");
  }
}

function descriptionAgentLabel(
  text: DescriptionDraftText["editor"],
  activity: DescriptionDraftView["agents"][number],
): string {
  return text.agentEdits(activity.agent.displayName);
}
