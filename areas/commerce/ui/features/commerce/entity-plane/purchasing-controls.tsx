import React from "react";
import { toast } from "sonner";
import type {
  CommerceEntity,
  CommerceListEntry,
} from "@kiji-kinetics/commerce-contracts";

import { Button, EmptyState, SideDrawer } from "@kiji-kinetics/ui/index";
import { Notice } from "@kiji-kinetics/ui/page-components";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  activatePurchasing,
  createSupplier,
  entityTypePageQuery,
  readCommerceGraph,
  reconcilePurchasing,
  updatePurchaseRequest,
  type CommerceGraphFetch,
  type CommerceMutationTransport,
  type PurchaseRequestUpdate,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import type {
  CommerceCollectionRow,
  CommercePublishedCollectionModel,
} from "./models";
import {
  CommerceBoardEntryDrawer,
  type CommerceBoardListColumn,
  type CommerceBoardListFact,
} from "./board-list";
import "../../shop-form.css";
import "./purchasing-controls.css";
import {
  normalizeInvoiceRegistrationNumber,
  supplierIdFromName,
  type PermissionRequired,
} from "@kiji-kinetics/control-api";
import { type SupplierCreation } from "@kiji-kinetics/commerce-control-api";
import {
  PermissionRequiredPrompt,
  permissionRequiredOf,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import {
  ENTITY_PLANE_MESSAGES,
  entityPlaneText,
} from "./entity-plane-messages";
import { COMMERCE_VALUE_ABSENT, commerceQuantityText } from "./presentation";

type PurchasingControlIntent =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "saving"; action: "activate" | "reconcile" | "create" }>
  | Readonly<{ kind: "saved"; message: string }>
  | Readonly<{
      kind: "failed";
      message: string;
      /** The permission that the refusal named, and the save to run again. */
      permission?: Readonly<{
        required: PermissionRequired;
        retry: () => void;
      }> | null;
    }>;

type InventoryItemsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; items: readonly CommerceEntity[] }>
  | Readonly<{ kind: "failed" }>;

type PurchasingControlsProps = Readonly<{
  organisationId: string;
  active: boolean;
  canManage: boolean;
  canOperate: boolean;
  mutate: CommerceMutationTransport | undefined;
  fetcher: CommerceGraphFetch | undefined;
  refresh: React.Dispatch<React.SetStateAction<number>>;
}>;

/**
 * The purchasing actions for this workspace. The directory itself is the page's
 * content and renders below; adding a supplier is one action here rather than a
 * standing form, because a directory is read far more often than appended to.
 */
export function PurchasingControls(
  props: PurchasingControlsProps,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES);
  const words = text.purchasing;
  const common = useMessages(COMMON_MESSAGES);
  const [intent, setIntent] = React.useState<PurchasingControlIntent>({
    kind: "idle",
  });
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<InventoryItemsState>({
    kind: "loading",
  });
  const [itemsRevision, setItemsRevision] = React.useState(0);
  const error = React.useRef<HTMLParagraphElement>(null);
  const formId = React.useId();
  // The drawer forgets its fields when it closes. A supplier has many, so what
  // a person typed stays until the supplier is saved.
  const draft = React.useRef<FormData | null>(null);
  React.useEffect(focusSupplierError.bind(null, error, open, intent), [
    open,
    intent,
  ]);
  React.useEffect(
    loadInventoryItemsEffect.bind(
      null,
      props.organisationId,
      props.fetcher,
      props.active,
      setItems,
    ),
    [props.organisationId, props.fetcher, props.active, itemsRevision],
  );
  if (props.mutate === undefined) return null;
  if (!props.active) {
    return props.canManage ? (
      <EmptyState
        title={words.setUp}
        description={words.setUpDescription}
        actions={
          <>
            <Button
              variant="primary"
              disabled={intent.kind === "saving"}
              onClick={activatePurchasingFromPanel.bind(null, props, setIntent)}
            >
              {intent.kind === "saving" ? words.settingUp : words.setUp}
            </Button>
            {renderPurchasingIntent(intent)}
          </>
        }
      />
    ) : (
      <Notice tone="warning" announcement="polite">
        {words.needsAdmin}
      </Notice>
    );
  }
  if (!props.canOperate) {
    return (
      <Notice tone="neutral" announcement="polite">
        {words.viewOnly}
      </Notice>
    );
  }
  const close = closeSupplierDialog.bind(null, setOpen);
  const saving = intent.kind === "saving";
  return (
    <section className="commerce-actions" aria-label={words.actions}>
      <div className="commerce-actions-row">
        <button
          type="button"
          className="connection-primary-action"
          onClick={openSupplierDialog.bind(null, setOpen)}
        >
          {words.addSupplier}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={saving}
          onClick={reconcilePurchasingFromPanel.bind(null, props, setIntent)}
        >
          {intent.kind === "saving" && intent.action === "reconcile"
            ? words.checkingStock
            : words.recheckStock}
        </button>
      </div>
      {open ? null : renderPurchasingIntent(intent)}
      <SideDrawer
        open={open}
        title={words.addSupplier}
        close={close}
        footer={
          <>
            <Button onClick={close}>{common.cancel}</Button>
            <Button
              variant="primary"
              type="submit"
              form={formId}
              disabled={
                saving || items.kind !== "ready" || items.items.length === 0
              }
            >
              {saving ? words.addingSupplier : words.addSupplier}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="side-drawer-body shop-form"
          onChange={keepSupplierDraft.bind(null, draft)}
          onSubmit={submitSupplierFromPanel.bind(
            null,
            props,
            setIntent,
            setOpen,
            draft,
          )}
        >
          <p className="shop-form-note">{words.dialogIntro}</p>
          {supplierFields(text).map(renderSupplierField.bind(null, draft))}
          {/* The label names the amount; the unit beside it has its own name. */}
          <label className="shop-form-field">
            <span>{words.minimumOrder}</span>
            <span className="commerce-supplier-minimum">
              <input
                name="minimumOrderQuantity"
                inputMode="decimal"
                placeholder="10"
                defaultValue={draftText(draft, "minimumOrderQuantity")}
              />
              <input
                name="minimumOrderUnit"
                aria-label={words.minimumOrderUnit}
                placeholder={words.unitExample}
                autoComplete="off"
                defaultValue={draftText(draft, "minimumOrderUnit")}
              />
            </span>
          </label>
          <fieldset className="commerce-supplier-items">
            <legend>{text.itemsTheySupply}</legend>
            {items.kind === "loading" ? (
              <p className="shop-form-note" role="status">
                {words.loadingItems}
              </p>
            ) : null}
            {items.kind === "failed" ? (
              <>
                <p className="shop-form-note" role="alert">
                  {words.itemsNotLoaded}
                </p>
                <Button
                  onClick={setItemsRevision.bind(null, incrementRevision)}
                >
                  {common.tryAgain}
                </Button>
              </>
            ) : null}
            {items.kind === "ready" && items.items.length === 0 ? (
              <p className="shop-form-note">{words.addItemsFirst}</p>
            ) : null}
            {items.kind === "ready" && items.items.length > 0 ? (
              <div className="commerce-supplier-item-rows">
                {items.items.map(renderInventoryItemChoice.bind(null, draft))}
              </div>
            ) : null}
          </fieldset>
          <label className="shop-form-field">
            <span>{words.purchasingNotes}</span>
            <textarea
              name="purchasingNotes"
              rows={3}
              placeholder={words.notesExample}
              defaultValue={draftText(draft, "purchasingNotes")}
            />
          </label>
          {intent.kind === "failed" ? (
            <p className="error-text" role="alert" ref={error} tabIndex={-1}>
              {intent.message}
            </p>
          ) : null}
        </form>
      </SideDrawer>
    </section>
  );
}

type SupplierDraft = React.RefObject<FormData | null>;

type SupplierField = Readonly<{
  label: string;
  input: React.InputHTMLAttributes<HTMLInputElement> &
    Readonly<{ name: string }>;
}>;

/** The fields of one line each, in the order of the form. */
function supplierFields(
  text: ReturnType<typeof entityPlaneText>,
): readonly SupplierField[] {
  const words = text.purchasing;
  return [
    {
      label: words.supplierName,
      input: {
        name: "displayName",
        required: true,
        placeholder: words.supplierNameExample,
      },
    },
    {
      label: words.legalName,
      input: {
        name: "legalName",
        required: true,
        placeholder: words.legalNameExample,
      },
    },
    { label: words.contact, input: { name: "contactName" } },
    { label: words.email, input: { name: "email", type: "email" } },
    { label: words.phone, input: { name: "phone", type: "tel" } },
    {
      label: text.country,
      input: { name: "countryCode", maxLength: 2, placeholder: "JP" },
    },
    {
      label: text.supplier.invoiceRegistrationNumber,
      input: {
        name: "invoiceRegistrationNumber",
        maxLength: 64,
        placeholder: "T1234567890123",
      },
    },
    {
      label: words.leadTimeDays,
      input: {
        name: "leadTimeDays",
        type: "number",
        min: 0,
        max: 365,
        required: true,
        placeholder: "5",
      },
    },
  ];
}

function renderSupplierField(
  draft: SupplierDraft,
  field: SupplierField,
): React.ReactNode {
  return (
    <label key={field.input.name} className="shop-form-field">
      <span>{field.label}</span>
      <input
        autoComplete="off"
        defaultValue={draftText(draft, field.input.name)}
        {...field.input}
      />
    </label>
  );
}

function keepSupplierDraft(
  draft: SupplierDraft,
  event: React.FormEvent<HTMLFormElement>,
): void {
  draft.current = new FormData(event.currentTarget);
}

function draftText(draft: SupplierDraft, name: string): string {
  const value = draft.current?.get(name);
  return typeof value === "string" ? value : "";
}

function renderInventoryItemChoice(
  draft: SupplierDraft,
  entity: CommerceEntity,
): React.ReactNode {
  const id = String(entity.reference.entityId);
  return (
    <label key={id}>
      <input
        type="checkbox"
        name="inventoryItemIds"
        value={id}
        defaultChecked={
          draft.current === null
            ? new URLSearchParams(window.location.search).get(
                "inventoryItem",
              ) === id
            : draft.current.getAll("inventoryItemIds").includes(id)
        }
      />
      <span>{entity.displayName}</span>
    </label>
  );
}

function focusSupplierError(
  error: React.RefObject<HTMLParagraphElement | null>,
  open: boolean,
  intent: PurchasingControlIntent,
): void {
  if (open && intent.kind === "failed") error.current?.focus();
}

/**
 * Loads the inventory items a supplier can be linked to, so the operator picks
 * from what exists rather than typing identifiers they cannot know.
 */
function loadInventoryItemsEffect(
  organisationId: string,
  fetcher: CommerceGraphFetch | undefined,
  active: boolean,
  setItems: React.Dispatch<React.SetStateAction<InventoryItemsState>>,
): () => void {
  if (!active) return noInventoryCleanup;
  setItems({ kind: "loading" });
  const state = { cancelled: false };
  void loadInventoryItems(organisationId, fetcher, state, setItems);
  return cancelInventoryLoad.bind(null, state);
}

async function loadInventoryItems(
  organisationId: string,
  fetcher: CommerceGraphFetch | undefined,
  state: { cancelled: boolean },
  setItems: React.Dispatch<React.SetStateAction<InventoryItemsState>>,
): Promise<void> {
  try {
    const result = await readCommerceGraph(
      organisationId,
      entityTypePageQuery("inventory_item"),
      fetcher,
    );
    if (!state.cancelled) setItems({ kind: "ready", items: result.entities });
  } catch {
    if (!state.cancelled) setItems({ kind: "failed" });
  }
}

function cancelInventoryLoad(state: { cancelled: boolean }): void {
  state.cancelled = true;
}

function noInventoryCleanup(): void {}

function openSupplierDialog(
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
): void {
  setOpen(true);
}

function closeSupplierDialog(
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
): void {
  setOpen(false);
}

/**
 * The list row of one purchase request: the supplier under the item, then the
 * amount, the due day and who orders it.
 */
export function purchaseRequestRowSummary(
  entry: CommerceListEntry,
  /** The value as the board shows it, or "" when the entry has none. */
  text: (attributeId: string) => string,
): Readonly<{
  secondary: string | null;
  columns: readonly CommerceBoardListColumn[];
}> {
  const supplier = text("supplier_id");
  const required = text("required_quantity");
  const owner = text("owner");
  const words = entityPlaneText().purchasing;
  return {
    secondary: supplier.length === 0 ? null : supplier,
    columns: [
      {
        id: "required_quantity",
        text:
          required.length === 0
            ? COMMERCE_VALUE_ABSENT
            : commerceQuantityText(required, text("quantity_unit")),
        numeric: true,
      },
      {
        id: "expected_delivery_at",
        text: purchaseRequestDue(entry),
        numeric: false,
      },
      {
        id: "owner",
        text: owner.length === 0 ? words.noOwner : owner,
        numeric: false,
      },
    ],
  };
}

/** "Due 3 Sep", or that the request has no date yet. */
function purchaseRequestDue(entry: CommerceListEntry): string {
  const words = entityPlaneText().purchasing;
  const delivery = listEntryLocalTimestamp(entry, "expected_delivery_at");
  if (delivery.length === 0) return words.noDate;
  const day = new Date(delivery).toLocaleDateString(portalLocale(), {
    day: "numeric",
    month: "short",
  });
  return words.due(day);
}

/** The facts that the order form edits, so the drawer shows them one time. */
const ORDER_FORM_FACTS: ReadonlySet<string> = new Set([
  "owner",
  "expected_delivery_at",
  "notes",
]);

/**
 * One purchase request in a drawer: its facts, its lane and, for a person who
 * may operate purchasing, the order: who orders it, the expected delivery and
 * notes, saved from the footer.
 */
export function PurchaseRequestDrawer(
  props: Readonly<{
    open: boolean;
    close: () => void;
    model: CommercePublishedCollectionModel;
    row: CommerceCollectionRow;
    href: string | null;
    facts: readonly CommerceBoardListFact[];
    laneControl: React.ReactNode;
    organisationId: string;
    canOperate: boolean;
    mutate: CommerceMutationTransport | undefined;
    refresh: React.Dispatch<React.SetStateAction<number>>;
  }>,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES);
  const words = text.purchasing;
  const [intent, setIntent] = React.useState<PurchasingControlIntent>({
    kind: "idle",
  });
  const formId = React.useId();
  const canOrder =
    props.model.list !== null && props.canOperate && props.mutate !== undefined;
  const saving = intent.kind === "saving";
  return (
    <CommerceBoardEntryDrawer
      open={props.open}
      close={props.close}
      title={props.row.entity.displayName}
      href={props.href}
      facts={canOrder ? props.facts.filter(isNotOrderFormFact) : props.facts}
      laneControl={props.laneControl}
      footer={
        canOrder ? (
          <button
            type="submit"
            form={formId}
            className="connection-primary-action"
            disabled={saving}
          >
            {saving ? text.saving : words.saveOrder}
          </button>
        ) : undefined
      }
    >
      {canOrder ? (
        <form
          id={formId}
          className="commerce-order-form"
          aria-label={words.orderFor(props.row.entity.displayName)}
          onSubmit={submitPurchaseRequestCard.bind(
            null,
            { ...props, saved: props.close },
            setIntent,
          )}
        >
          <label>
            <span>{words.whoIsOrdering}</span>
            <input
              name="owner"
              required
              autoComplete="off"
              defaultValue={listEntryText(props.row.entry, "owner")}
            />
          </label>
          <label>
            <span>{words.expectedDelivery}</span>
            <input
              name="expectedDeliveryAt"
              type="datetime-local"
              defaultValue={listEntryLocalTimestamp(
                props.row.entry,
                "expected_delivery_at",
              )}
            />
          </label>
          <label>
            <span>{words.notes}</span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={listEntryText(props.row.entry, "notes")}
            />
          </label>
          {renderPurchasingIntent(intent, props.organisationId, setIntent)}
        </form>
      ) : null}
    </CommerceBoardEntryDrawer>
  );
}

function isNotOrderFormFact(fact: CommerceBoardListFact): boolean {
  return !ORDER_FORM_FACTS.has(fact.id);
}

/**
 * The purchase request needs a stable identifier, but an operator has no way to
 * know one. An existing request keeps its identifier; a new one takes the
 * queue entry's, which is already unique per requirement.
 */
function purchaseRequestIdFor(entry: CommerceListEntry): string {
  const existing = listEntryText(entry, "purchase_request_id");
  return existing.length > 0 ? existing : `pr-${String(entry.entryId)}`;
}

async function activatePurchasingFromPanel(
  props: PurchasingControlsProps,
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
): Promise<void> {
  if (props.mutate === undefined) return;
  setIntent({ kind: "saving", action: "activate" });
  try {
    await activatePurchasing(props.organisationId, props.mutate);
    setIntent({ kind: "idle" });
    toast.success(entityPlaneText().purchasing.ready);
    props.refresh(incrementRevision);
  } catch (error) {
    setIntent({ kind: "failed", message: purchasingErrorMessage(error) });
  }
}

async function reconcilePurchasingFromPanel(
  props: PurchasingControlsProps,
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
): Promise<void> {
  if (props.mutate === undefined) return;
  setIntent({ kind: "saving", action: "reconcile" });
  try {
    await reconcilePurchasing(props.organisationId, props.mutate);
    setIntent({ kind: "idle" });
    toast.success(entityPlaneText().purchasing.stockChecked);
    props.refresh(incrementRevision);
  } catch (error) {
    setIntent({ kind: "failed", message: purchasingErrorMessage(error) });
  }
}

async function submitSupplierFromPanel(
  props: PurchasingControlsProps,
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
  draft: SupplierDraft,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  if (props.mutate === undefined) return;
  let supplier: SupplierCreation;
  try {
    supplier = supplierCreationFromForm(new FormData(event.currentTarget));
  } catch (error) {
    setIntent({ kind: "failed", message: purchasingErrorMessage(error) });
    return;
  }
  setIntent({ kind: "saving", action: "create" });
  try {
    await createSupplier(props.organisationId, supplier, props.mutate);
    draft.current = null;
    setIntent({ kind: "idle" });
    setOpen(false);
    toast.success(entityPlaneText().purchasing.added(supplier.displayName));
    props.refresh(incrementRevision);
  } catch (error) {
    // The drawer stays open so the operator keeps everything they typed.
    setIntent({ kind: "failed", message: purchasingErrorMessage(error) });
  }
}

async function submitPurchaseRequestCard(
  props: Readonly<{
    model: CommercePublishedCollectionModel;
    row: CommerceCollectionRow;
    organisationId: string;
    mutate: CommerceMutationTransport | undefined;
    refresh: React.Dispatch<React.SetStateAction<number>>;
    /** Closes the drawer. A refused save keeps it open with the edits. */
    saved: () => void;
  }>,
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const list = props.model.list;
  if (list === null || props.mutate === undefined) return;
  let update: PurchaseRequestUpdate;
  try {
    update = purchaseRequestUpdateFromForm(
      new FormData(event.currentTarget),
      purchaseRequestIdFor(props.row.entry),
    );
  } catch (error) {
    setIntent({ kind: "failed", message: purchasingErrorMessage(error) });
    return;
  }
  await savePurchaseRequest(props, setIntent, update);
}

async function savePurchaseRequest(
  props: Parameters<typeof submitPurchaseRequestCard>[0],
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
  update: PurchaseRequestUpdate,
): Promise<void> {
  const list = props.model.list;
  if (list === null || props.mutate === undefined) return;
  setIntent({ kind: "saving", action: "reconcile" });
  try {
    await updatePurchaseRequest(
      props.organisationId,
      list,
      props.row.entry,
      update,
      props.mutate,
    );
    setIntent({ kind: "idle" });
    props.saved();
    toast.success(entityPlaneText().purchasing.orderSaved);
    props.refresh(incrementRevision);
  } catch (error) {
    const permission = permissionRequiredOf(error);
    setIntent({
      kind: "failed",
      message:
        permission === null
          ? purchasingErrorMessage(error)
          : entityPlaneText().purchasing.savingNeedsPermission,
      permission:
        permission === null
          ? null
          : {
              required: permission,
              retry: retryPurchaseRequest.bind(null, props, setIntent, update),
            },
    });
  }
}

function retryPurchaseRequest(
  props: Parameters<typeof submitPurchaseRequestCard>[0],
  setIntent: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
  update: PurchaseRequestUpdate,
): void {
  void savePurchaseRequest(props, setIntent, update);
}

function supplierCreationFromForm(form: FormData): SupplierCreation {
  const words = entityPlaneText().purchasing;
  const displayName = requiredFormText(form, "displayName", words.enterName);
  const inventoryItemIds = form
    .getAll("inventoryItemIds")
    .filter(isInventoryItemField)
    .map(normalizeInventoryItemId)
    .filter(nonemptyText);
  if (inventoryItemIds.length === 0) {
    throw new Error(words.chooseItem);
  }
  if (new Set(inventoryItemIds).size !== inventoryItemIds.length) {
    throw new Error(words.itemOnce);
  }
  const leadTimeDays = Number(
    requiredFormText(form, "leadTimeDays", words.enterLeadTime),
  );
  if (
    !Number.isSafeInteger(leadTimeDays) ||
    leadTimeDays < 0 ||
    leadTimeDays > 365
  ) {
    throw new Error(words.leadTimeRange);
  }
  const minimumOrderQuantity = optionalFormText(form, "minimumOrderQuantity");
  const minimumOrderUnit = optionalFormText(form, "minimumOrderUnit");
  if ((minimumOrderQuantity === null) !== (minimumOrderUnit === null)) {
    throw new Error(words.minimumBoth);
  }
  const invoiceRegistrationNumber = normalizeInvoiceRegistrationNumber(
    optionalFormText(form, "invoiceRegistrationNumber"),
  );
  if (!invoiceRegistrationNumber.ok) {
    throw new Error(entityPlaneText().supplier.invoiceRegistrationInvalid);
  }
  return {
    supplierId: requiredSupplierId(displayName),
    displayName,
    legalName: requiredFormText(form, "legalName", words.enterLegalName),
    countryCode: optionalFormText(form, "countryCode"),
    contactName: optionalFormText(form, "contactName"),
    email: optionalFormText(form, "email"),
    phone: optionalFormText(form, "phone"),
    leadTimeDays,
    minimumOrderQuantity,
    minimumOrderUnit,
    purchasingNotes: optionalFormText(form, "purchasingNotes"),
    inventoryItemIds,
    invoiceRegistrationNumber: invoiceRegistrationNumber.value,
  };
}

function purchaseRequestUpdateFromForm(
  form: FormData,
  purchaseRequestId: string,
): PurchaseRequestUpdate {
  const expectedDelivery = optionalFormText(form, "expectedDeliveryAt");
  const expectedDeliveryAt =
    expectedDelivery === null ? null : new Date(expectedDelivery).toISOString();
  return {
    owner: requiredFormText(
      form,
      "owner",
      entityPlaneText().purchasing.enterOwner,
    ),
    purchaseRequestId,
    expectedDeliveryAt,
    notes: optionalFormText(form, "notes"),
  };
}

function requiredFormText(
  form: FormData,
  field: string,
  message: string,
): string {
  const value = optionalFormText(form, field);
  if (value === null) throw new Error(message);
  return value;
}

function requiredSupplierId(displayName: string): string {
  const supplierId = supplierIdFromName(displayName);
  if (supplierId === null)
    throw new Error(entityPlaneText().purchasing.nameNeedsLetters);
  return supplierId;
}

function isInventoryItemField(value: FormDataEntryValue): value is string {
  return typeof value === "string";
}

function optionalFormText(form: FormData, field: string): string | null {
  const value = form.get(field);
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length === 0 ? null : normalized;
}

function listEntryText(entry: CommerceListEntry, attributeId: string): string {
  const attribute = entry.attributeValues.find(
    listEntryAttributeHasId.bind(null, attributeId),
  );
  if (attribute === undefined) return "";
  return attribute.value.kind === "short_text" ||
    attribute.value.kind === "long_text"
    ? attribute.value.value
    : "";
}

function listEntryLocalTimestamp(
  entry: CommerceListEntry,
  attributeId: string,
): string {
  const attribute = entry.attributeValues.find(
    listEntryAttributeHasId.bind(null, attributeId),
  );
  if (attribute === undefined || attribute.value.kind !== "timestamp")
    return "";
  const instant = new Date(attribute.value.value);
  const local = new Date(
    instant.getTime() - instant.getTimezoneOffset() * 60_000,
  );
  return local.toISOString().slice(0, 16);
}

function listEntryAttributeHasId(
  attributeId: string,
  attribute: CommerceListEntry["attributeValues"][number],
): boolean {
  return attribute.attributeId === attributeId;
}

function normalizeInventoryItemId(value: string): string {
  return value.trim();
}

function nonemptyText(value: string): boolean {
  return value.length > 0;
}

function incrementRevision(value: number): number {
  return value + 1;
}

function renderPurchasingIntent(
  intent: PurchasingControlIntent,
  organisationId?: string,
  setIntent?: React.Dispatch<React.SetStateAction<PurchasingControlIntent>>,
): React.ReactNode {
  if (intent.kind === "idle" || intent.kind === "saving") return null;
  return intent.kind === "saved" ? (
    <Notice tone="success" announcement="polite">
      {intent.message}
    </Notice>
  ) : (
    <Notice tone="warning" announcement="polite">
      {intent.message}
      {intent.permission != null &&
      organisationId !== undefined &&
      setIntent !== undefined ? (
        <PermissionRequiredPrompt
          organisationId={organisationId}
          permission={intent.permission.required}
          action={entityPlaneText().purchasing.savingOrder}
          grantScope={entityPlaneText().forThisEntry}
          onAllowed={intent.permission.retry}
          language={portalLanguage()}
          onClose={setIntent.bind(null, { ...intent, permission: null })}
        />
      ) : null}
    </Notice>
  );
}

function purchasingErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : entityPlaneText().purchasing.notUpdated;
}
