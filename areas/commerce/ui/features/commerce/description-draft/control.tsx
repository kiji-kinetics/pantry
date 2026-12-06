import React from "react";
import type { CommerceEntity } from "@kiji-kinetics/commerce-contracts";
import { ControlApiError, controlRead } from "@kiji-kinetics/control/portal/control-client";
import type {
  CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { SlackThreadControl } from "./slack-thread-control";
import type { ProductDescriptionSnapshot } from "./editor";
import type { ProductDescriptionActionTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/action";
import "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/styles.css";
import { type ProductDescriptionResponse, parseProductDescriptionResponse } from "@kiji-kinetics/control-api/portal/description-draft";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "../commerce-messages";
import { DESCRIPTION_DRAFT_MESSAGES, type DescriptionDraftText } from "./description-draft-messages";

const DescriptionEditor = React.lazy(loadEditor);

function loadEditor() { return import("./editor"); }

type ProductDescriptionSnapshotState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; value: ProductDescriptionResponse }>
  | Readonly<{ kind: "failed"; message: string }>;

type DraftControlState =
  | Readonly<{ kind: "closed" }>
  | Readonly<{ kind: "open"; productRevision: number; snapshot: ProductDescriptionSnapshotState }>;

type ProductDescriptionLoad = {
  kind: "active" | "cancelled";
  organisationId: string;
  productId: string;
  setState: React.Dispatch<React.SetStateAction<DraftControlState>>;
};

export function ProductDescriptionDraftControl(props: Readonly<{
  organisationId: string;
  entity: CommerceEntity;
  canPropose?: boolean;
  actionTransport?: ProductDescriptionActionTransport;
  onActionProposed?: (action: CommerceActionRecord) => void;
  actionBusy?: boolean;
}>): React.ReactNode {
  const [state, setState] = React.useState<DraftControlState>({ kind: "closed" });
  const sourceRevision = React.useRef<number | null>(null);
  const entity = props.entity;
  const productId = entity.reference.entityId;
  const source = entity.reference.origin === "system" && entity.reference.typeId === "product" &&
    entity.provenance !== undefined && entity.freshness !== undefined && entity.provenance.source === "commerce"
    ? { revision: entity.provenance.revision, freshness: entity.freshness.state } : null;
  const snapshotKind = state.kind === "open" ? state.snapshot.kind : "idle";
  const text = DESCRIPTION_DRAFT_MESSAGES[useLanguage()];

  React.useEffect(
    loadProductDescriptionEffect.bind(null, props.organisationId, productId, state, setState),
    [props.organisationId, productId, state.kind, snapshotKind],
  );
  React.useEffect(
    refreshProductDescriptionOnSourceChange.bind(null, source?.revision, sourceRevision, setState),
    [source?.revision],
  );

  if (state.kind === "closed" && source === null) return null;
  return <section className="commerce-dossier-section description-draft-section" aria-labelledby="description-draft-title">
    <div className="description-draft-heading">
      <h3 id="description-draft-title">{text.title}</h3>
      {state.kind === "closed" && source !== null &&
        <button type="button" className="secondary" disabled={source.freshness !== "current"}
          onClick={openDescriptionEditor.bind(null, source.revision, setState)}>
          {text.edit}
        </button>}
    </div>
    {state.kind === "open"
      ? <div className="description-draft-workspace">
          <div className="description-draft-editor-column">
            <React.Suspense fallback={<p className="description-draft-loading" role="status">{text.loadingEditor}</p>}>
              {source === null && <p className="description-draft-source-warning">{text.sourceUnavailable}</p>}
              <DescriptionEditor key={`${props.organisationId}:${productId}`} organisationId={props.organisationId}
                productId={productId} currentProductRevision={source?.revision ?? state.productRevision}
                currentProduct={currentProductSnapshot(state.snapshot)} canPropose={props.canPropose === true}
                actionBusy={props.actionBusy === true} actionTransport={props.actionTransport}
                onActionProposed={props.onActionProposed === undefined
                  ? undefined
                  : handleProductDescriptionAction.bind(null, setState, props.onActionProposed)}
                onReviewRefresh={refreshProductDescription.bind(null, setState)} />
            </React.Suspense>
          </div>
          <ProductDescriptionReference text={text} state={state.snapshot} onRetry={retryProductDescription.bind(null, state, setState)} />
          <SlackThreadControl
            path={`${productDescriptionPath(props.organisationId, productId)}/shared-thread`}
            description={text.slackDescription}
          />
        </div>
      : source !== null && source.freshness !== "current" &&
        <p className="description-draft-source-warning">{text.refreshSource}</p>}
  </section>;
}

function openDescriptionEditor(productRevision: number, setState: React.Dispatch<React.SetStateAction<DraftControlState>>): void {
  setState({ kind: "open", productRevision, snapshot: { kind: "loading" } });
}

function retryProductDescription(state: DraftControlState, setState: React.Dispatch<React.SetStateAction<DraftControlState>>): void {
  if (state.kind !== "open") return;
  setState({ kind: "open", productRevision: state.productRevision, snapshot: { kind: "loading" } });
}

function loadProductDescriptionEffect(
  organisationId: string,
  productId: string,
  state: DraftControlState,
  setState: React.Dispatch<React.SetStateAction<DraftControlState>>,
): () => void {
  if (state.kind !== "open" || state.snapshot.kind !== "loading") return noCleanup;
  const request: ProductDescriptionLoad = { kind: "active", organisationId, productId, setState };
  void loadProductDescription(request);
  return cancelProductDescriptionLoad.bind(null, request);
}

async function loadProductDescription(request: ProductDescriptionLoad): Promise<void> {
  try {
    const response = await controlRead(productDescriptionPath(request.organisationId, request.productId));
    const value = parseProductDescriptionResponse(response, request.productId);
    if (request.kind === "active") request.setState(updateProductDescriptionSnapshot.bind(null, value));
  } catch (error) {
    if (request.kind === "active") request.setState(failProductDescriptionSnapshot.bind(null, productDescriptionError(error)));
  }
}

function cancelProductDescriptionLoad(request: ProductDescriptionLoad): void {
  request.kind = "cancelled";
}

function updateProductDescriptionSnapshot(
  value: ProductDescriptionResponse,
  state: DraftControlState,
): DraftControlState {
  return state.kind === "open" && state.snapshot.kind === "loading"
    ? { kind: "open", productRevision: state.productRevision, snapshot: { kind: "ready", value } }
    : state;
}

function failProductDescriptionSnapshot(message: string, state: DraftControlState): DraftControlState {
  return state.kind === "open" && state.snapshot.kind === "loading"
    ? { kind: "open", productRevision: state.productRevision, snapshot: { kind: "failed", message } }
    : state;
}

function productDescriptionPath(organisationId: string, productId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/products/${encodeURIComponent(productId)}/description-draft`;
}

function currentProductSnapshot(state: ProductDescriptionSnapshotState): ProductDescriptionSnapshot | null {
  return state.kind === "ready"
    ? { productId: state.value.canonicalProductId, title: state.value.product.title, description: state.value.product.description, revision: state.value.product.revision }
    : null;
}

function handleProductDescriptionAction(
  setState: React.Dispatch<React.SetStateAction<DraftControlState>>,
  onActionProposed: ((action: CommerceActionRecord) => void) | undefined,
  action: CommerceActionRecord,
): void {
  onActionProposed?.(action);
  setState(refreshProductDescriptionSnapshot);
}

function refreshProductDescription(setState: React.Dispatch<React.SetStateAction<DraftControlState>>): void {
  setState(refreshProductDescriptionSnapshot);
}

function refreshProductDescriptionOnSourceChange(
  revision: number | undefined,
  previousRevision: React.MutableRefObject<number | null>,
  setState: React.Dispatch<React.SetStateAction<DraftControlState>>,
): void {
  if (revision === undefined) return;
  const prior = previousRevision.current;
  previousRevision.current = revision;
  if (prior === null || prior === revision) return;
  setState(refreshProductDescriptionSnapshot);
}

function refreshProductDescriptionSnapshot(state: DraftControlState): DraftControlState {
  return state.kind === "open"
    ? { kind: "open", productRevision: state.productRevision, snapshot: { kind: "loading" } }
    : state;
}

function productDescriptionError(error: unknown): string {
  if (error instanceof ControlApiError) return error.message;
  return DESCRIPTION_DRAFT_MESSAGES[portalLanguage()].loadFailed;
}

function ProductDescriptionReference(props: Readonly<{
  text: DescriptionDraftText;
  state: ProductDescriptionSnapshotState;
  onRetry: () => void;
}>): React.ReactNode {
  const text = props.text;
  return <aside className="description-draft-reference" aria-labelledby="description-draft-reference-title">
    <p className="description-draft-eyebrow">{text.currentProduct}</p>
    <h4 id="description-draft-reference-title">{text.productDescription}</h4>
    {props.state.kind === "loading" && <p className="description-draft-muted" role="status">{text.loadingDescription}</p>}
    {props.state.kind === "failed" && <>
      <p className="description-draft-error" role="status">{props.state.message}</p>
      <button type="button" className="secondary description-draft-retry" onClick={props.onRetry}>{COMMERCE_MESSAGES[portalLanguage()].retry}</button>
    </>}
    {props.state.kind === "ready" && <>
      <p className="description-draft-product-title">{props.state.value.product.title}</p>
      <p className="description-draft-current-copy">
        {props.state.value.product.description || text.noDescriptionYet}
      </p>
      <p className="description-draft-reference-note">{text.referenceNote}</p>
    </>}
  </aside>;
}

function noCleanup(): void {}
