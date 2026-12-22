import React from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { ProductDescriptionDraftControl } from "../description-draft/control";
import { ProductSaleDetails } from "./product-sale-details";
import type { ProductDescriptionActionTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/action";
import { PageLink } from "@kiji-kinetics/ui/page-link";
import { ButtonLink } from "@kiji-kinetics/ui/index";
import type {
  AttributeValue,
  CommerceEntity,
  CommerceEntityRef,
  CommerceGraphQueryResult,
  CommerceListEntry,
  CommerceRelationship,
} from "@kiji-kinetics/commerce-contracts";
import { SUPPLIER_ENTITY_TYPE_ID } from "@kiji-kinetics/commerce-client";
import {
  EmptyState,
  Notice,
  StatusChip,
} from "@kiji-kinetics/ui/page-components";
import {
  commerceAttributeLabel,
  commerceRelationshipLabel,
  commerceSourceLabel,
  commerceStatusChip,
  formatCommerceAttributeValue,
  formatCommerceTimestamp,
  isNumericCommerceValue,
} from "./presentation";
import {
  buildCommerceEntityDossierModel,
  type CommerceEntityDossierModel,
} from "./models";
import type {
  CommerceGraphFetch,
  CommerceMutationTransport,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import { SupplierRecordDetails } from "./supplier-directory";
import type { CommerceOperationsTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/operations";
import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { assertNever } from "@kiji-kinetics/std";
import { useDossierSurface } from "./dossier-surface";
import {
  CommerceActivityPanel,
  type CommerceActivityRouteState,
} from "./activity-panel";
import type { CommerceEntityPlaneRouteProps } from "./entity-plane-types";
import {
  backToCommerceCollection,
  commerceEntityName,
} from "./entity-plane-shared";
import { OrderCancellationControl } from "./order-cancellation";
import { OrderPaymentsSection } from "./order-payments";
import { ENTITY_PLANE_MESSAGES } from "./entity-plane-messages";
import { isOrderGiftAttribute } from "./entity-attribute-columns";
import { OrderGiftSection } from "../../orders/order-gift-section";
import { ORDERS_MESSAGES } from "../../orders/orders-messages";

export function CommerceEntityDossier(
  props: Readonly<{
    props: CommerceEntityPlaneRouteProps;
    page: "products" | "orders" | "suppliers";
    result: CommerceGraphQueryResult;
    activity: CommerceActivityRouteState;
  }>,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES).dossier;
  const typeId =
    props.page === "products"
      ? "product"
      : props.page === "orders"
        ? "order"
        : SUPPLIER_ENTITY_TYPE_ID;
  const origin = props.page === "suppliers" ? "custom" : "system";
  const entity = props.result.entities.find(
    (candidate) =>
      candidate.reference.origin === origin &&
      candidate.reference.typeId === typeId,
  );
  if (entity === undefined) {
    return (
      <EmptyState
        title={text.notFoundTitle}
        detail={text.notFoundDetail}
        action={
          <button
            type="button"
            onClick={backToCommerceCollection.bind(
              null,
              props.props.onBack,
              props.page,
            )}
          >
            {text.back}
          </button>
        }
      />
    );
  }
  const dossier = buildCommerceEntityDossierModel(
    props.result,
    entity.reference,
  );
  if (!dossier.ok)
    return (
      <Notice tone="warning" announcement="polite">
        {text.notAssembled}
      </Notice>
    );
  return (
    <CommerceEntityDossierView
      model={dossier.value}
      page={props.page}
      activity={props.activity}
      resourceHref={props.props.resourceHref}
      onBack={backToCommerceCollection.bind(
        null,
        props.props.onBack,
        props.page,
      )}
      organisationId={props.props.organisationId}
      fetcher={props.props.fetcher}
      canPropose={props.props.canManage === true}
      canOperate={props.props.canOperate === true}
      mutate={props.props.mutate}
      commerceOperations={props.props.commerceOperations}
      descriptionDraftActions={props.props.descriptionDraftActions}
      onActionProposed={props.props.onActionProposed}
      actionBusy={props.props.actionBusy === true}
    />
  );
}

function CommerceEntityDossierView(
  props: Readonly<{
    model: CommerceEntityDossierModel;
    page: "products" | "orders" | "suppliers";
    activity: CommerceActivityRouteState;
    resourceHref: CommerceEntityPlaneRouteProps["resourceHref"];
    onBack: () => void;
    organisationId: string;
    fetcher: CommerceGraphFetch | undefined;
    canPropose: boolean;
    /** Staff who work the orders read an order's payments. */
    canOperate: boolean;
    mutate: CommerceMutationTransport | undefined;
    commerceOperations: CommerceOperationsTransport | undefined;
    descriptionDraftActions: ProductDescriptionActionTransport | undefined;
    onActionProposed: ((action: CommerceActionRecord) => void) | undefined;
    actionBusy: boolean;
  }>,
): React.ReactNode {
  const language = useLanguage();
  const messages = ENTITY_PLANE_MESSAGES[language];
  const text = messages.dossier;
  const label = commerceEntityName(props.model.entity);
  useDossierSurface(props.page, props.model, label);
  const noAttributes = props.model.entity.attributes.length === 0;
  const labelIsDisplayName = label === props.model.entity.displayName;
  // A supplier is a record of its own with no source; the first source would
  // be that of a linked item.
  const supplier = props.page === "suppliers";
  const source = supplier ? null : commerceDossierSource(props.model);
  const from = source === null ? null : text.from(source);
  const relationships = seedIncidentRelationships(props.model);
  // The order's own id in Commerce, for the reads of a Kiji Checkout order.
  const commerceOrderId =
    props.page === "orders" &&
    "provenance" in props.model.entity &&
    props.model.entity.provenance?.source === "commerce"
      ? props.model.entity.provenance.resourceId
      : null;
  // The Gift section shows the gift of an order, so Details leaves it out.
  const facts =
    props.page === "orders"
      ? props.model.entity.attributes.filter(isNoGiftAttribute)
      : props.model.entity.attributes;
  // A section with nothing in it is left out.
  const items =
    relationships.length === 0 ? null : (
      <section
        className="commerce-dossier-section"
        aria-labelledby="commerce-relationships-title"
      >
        <h3 id="commerce-relationships-title">
          {supplier ? messages.itemsTheySupply : text.relatedRecords}
        </h3>
        <ul className="commerce-relationship-list">
          {relationships.map(
            renderRelationship.bind(
              null,
              props.model.traversal.entities,
              props.model.entity.reference,
              props.resourceHref,
              !supplier,
            ),
          )}
        </ul>
      </section>
    );
  const history = (
    <>
      {props.model.contextualListEntries.length === 0 ? null : (
        <section
          className="commerce-dossier-section"
          aria-labelledby="commerce-list-context-title"
        >
          <h3 id="commerce-list-context-title">{text.operationalDetails}</h3>
          <dl className="commerce-facts">
            {props.model.contextualListEntries.flatMap(
              renderContextualListEntry,
            )}
          </dl>
        </section>
      )}
      <CommerceActivityPanel activity={props.activity} />
    </>
  );
  // A record heads its own page: the record's name is the page title.
  return (
    <section
      className="portal-band commerce-panel commerce-dossier commerce-record"
      aria-labelledby="portal-page-title"
    >
      <button type="button" className="commerce-back" onClick={props.onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        {text.backTo(workspacePageText(props.page, language).navigationLabel)}
      </button>
      <div className="section-heading">
        <h1 id="portal-page-title" tabIndex={-1}>
          {label}
        </h1>
        {from === null ? null : <p>{from}</p>}
      </div>
      <DossierFreshnessNotice entity={props.model.entity} />
      {/* The actions of the record, in one row under its name. */}
      <div className="commerce-record-actions">
        {commerceOrderId !== null && props.canOperate ? (
          <ButtonLink
            to={props.resourceHref(
              props.model.entity.reference.entityId,
              "order",
              "packing_slip",
            )}
          >
            {ORDERS_MESSAGES[language].slip.title}
          </ButtonLink>
        ) : null}
        <OrderCancellationControl
          organisationId={props.organisationId}
          page={props.page}
          entity={props.model.entity}
          canPropose={props.canPropose}
          commerceOperations={props.commerceOperations}
          onActionProposed={props.onActionProposed}
          actionBusy={props.actionBusy}
        />
      </div>
      {supplier ? (
        <SupplierRecordDetails
          organisationId={props.organisationId}
          fetcher={props.fetcher}
          entity={props.model.entity}
          items={items}
          history={history}
          mutate={props.mutate}
          canEdit={props.canPropose}
        />
      ) : (
        <>
          <section
            className="commerce-dossier-section"
            aria-labelledby="commerce-attributes-title"
          >
            <h3 id="commerce-attributes-title">{text.details}</h3>
            {props.page === "products" ? (
              <ProductSaleDetails
                organisationId={props.organisationId}
                productId={props.model.entity.reference.entityId}
                canEdit={props.canPropose}
              />
            ) : null}
            {props.page === "products" && noAttributes ? null : noAttributes &&
              labelIsDisplayName ? (
              <p className="empty-state commerce-empty">{text.noDetails}</p>
            ) : (
              <dl className="commerce-facts">
                {facts.map(renderEntityAttribute)}
                {labelIsDisplayName ? null : (
                  <div className="commerce-fact-prose">
                    <dt>{text.id}</dt>
                    <dd>{props.model.entity.displayName}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>
          {props.page === "orders" ? (
            <OrderGiftSection
              organisationId={props.organisationId}
              orderId={commerceOrderId}
              entity={props.model.entity}
              canOperate={props.canOperate}
            />
          ) : null}
          {commerceOrderId !== null && props.canOperate ? (
            <OrderPaymentsSection
              organisationId={props.organisationId}
              orderId={commerceOrderId}
              canRecord={props.canPropose}
              onActionProposed={props.onActionProposed}
            />
          ) : null}
          <ProductDescriptionDraftControl
            key={`${props.organisationId}:${props.model.entity.reference.entityId}`}
            organisationId={props.organisationId}
            entity={props.model.entity}
            canPropose={props.canPropose}
            actionTransport={props.descriptionDraftActions}
            onActionProposed={props.onActionProposed}
            actionBusy={props.actionBusy}
          />
          {items}
          {history}
        </>
      )}
    </section>
  );
}

/** One line when the record may be out of date; nothing when it is current. */
function DossierFreshnessNotice(props: {
  readonly entity: CommerceEntity;
}): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES).dossier;
  const freshness =
    "freshness" in props.entity ? props.entity.freshness : undefined;
  if (freshness === undefined) return null;
  switch (freshness.state) {
    case "current":
      return null;
    case "stale":
      return (
        <Notice tone="warning" announcement="none">
          {text.stale(formatCommerceTimestamp(freshness.observedAt))}
        </Notice>
      );
    case "unavailable":
      return (
        <Notice tone="warning" announcement="none">
          {text.unconfirmed}
        </Notice>
      );
    default:
      return assertNever(freshness, "Unhandled commerce graph value");
  }
}

/**
 * A linked record; `showKind` adds what the link is, when no heading says it.
 * Without it, as under "Items they supply", a link row ends in a chevron.
 */
function renderRelationship(
  entities: readonly CommerceEntity[],
  seed: CommerceEntityRef,
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  showKind: boolean,
  relationship: CommerceRelationship,
): React.ReactNode {
  const related = sameEntityRef(relationship.source, seed)
    ? relationship.target
    : relationship.source;
  const entity = entities.find((candidate) =>
    sameEntityRef(candidate.reference, related),
  );
  const link =
    entity === undefined ? null : entityResourceLink(resourceHref, entity);
  const label =
    entity === undefined
      ? entityReferenceLabel(related)
      : commerceEntityName(entity);
  return (
    <li key={`${relationship.origin}:${relationship.relationshipId}`}>
      {link === null ? (
        <strong>{label}</strong>
      ) : (
        <PageLink to={link}>
          <strong>{label}</strong>
        </PageLink>
      )}
      {showKind ? (
        <span>
          {commerceRelationshipLabel(
            String(relationship.definition.definitionId),
          )}
        </span>
      ) : link === null ? null : (
        <ChevronRight size={16} aria-hidden="true" />
      )}
    </li>
  );
}

function isNoGiftAttribute(
  attribute: CommerceEntity["attributes"][number],
): boolean {
  return !isOrderGiftAttribute(String(attribute.attributeId));
}

function renderEntityAttribute(
  attribute: CommerceEntity["attributes"][number],
): React.ReactNode {
  return renderAttributeFact(
    String(attribute.attributeId),
    attribute,
    attribute.value.kind === "long_text" ? "commerce-fact-prose" : undefined,
  );
}

function renderContextualListEntry(
  entry: CommerceListEntry,
): readonly React.ReactNode[] {
  return entry.attributeValues.map(
    renderContextualListAttribute.bind(null, entry),
  );
}

function renderContextualListAttribute(
  entry: CommerceListEntry,
  attribute: CommerceListEntry["attributeValues"][number],
): React.ReactNode {
  return renderAttributeFact(
    `${entry.listId}:${entry.entryId}:${attribute.attributeId}`,
    attribute,
    undefined,
  );
}

/**
 * One attribute as its label and its value. The attributes of a system record
 * and of a list entry arrive without their definitions, so the label comes
 * from the identifier and a status shows as a chip of its option.
 */
function renderAttributeFact(
  key: string,
  attribute: Readonly<{ attributeId: string; value: AttributeValue }>,
  className: string | undefined,
): React.ReactNode {
  const chip = commerceStatusChip(attribute.value, undefined);
  return (
    <div key={key} className={className}>
      <dt>{commerceAttributeLabel(attribute.attributeId, undefined)}</dt>
      <dd
        className={
          isNumericCommerceValue(attribute.value)
            ? "commerce-numeric"
            : undefined
        }
      >
        {chip === null ? (
          formatCommerceAttributeValue(attribute.value, undefined)
        ) : (
          <StatusChip status={chip} />
        )}
      </dd>
    </div>
  );
}

export function entityResourceLink(
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  entity: CommerceEntity,
): string | null {
  if (
    entity.reference.origin === "custom" &&
    entity.reference.typeId === SUPPLIER_ENTITY_TYPE_ID
  ) {
    return resourceHref(entity.reference.entityId, "supplier");
  }
  if (entity.reference.origin !== "system") return null;
  if (entity.reference.typeId === "product")
    return resourceHref(entity.reference.entityId, "product");
  if (entity.reference.typeId === "order")
    return resourceHref(entity.reference.entityId, "order");
  return null;
}

function entityReferenceLabel(reference: CommerceEntityRef): string {
  return `${reference.typeId}:${reference.entityId}`;
}

/**
 * Only the records linked directly to this one. A two-hop traversal also
 * returns edges between two of those neighbours, which would list a neighbour a
 * second time under the label of a relationship this record is not part of.
 */
function seedIncidentRelationships(
  model: CommerceEntityDossierModel,
): readonly CommerceRelationship[] {
  const seed = model.entity.reference;
  return model.traversal.relationships.filter(
    (relationship) =>
      sameEntityRef(relationship.source, seed) ||
      sameEntityRef(relationship.target, seed),
  );
}

/** Where the record's facts come from, or null when nothing says. */
function commerceDossierSource(
  model: CommerceEntityDossierModel,
): string | null {
  const provenance = model.provenance[0];
  return provenance === undefined
    ? null
    : commerceSourceLabel(String(provenance.source));
}

function sameEntityRef(
  left: CommerceEntityRef,
  right: CommerceEntityRef,
): boolean {
  return (
    left.origin === right.origin &&
    left.typeId === right.typeId &&
    left.entityId === right.entityId
  );
}
