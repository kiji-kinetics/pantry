import { Select } from "@kiji-kinetics/ui/select";
import { commerceOptionItem } from "./select-items";
import React from "react";
import { toast } from "sonner";
import type {
  AttributeDefinitionId,
  CommerceListEntry,
} from "@kiji-kinetics/commerce-contracts";
import { REPLENISHMENT_QUEUE_LIST_ID } from "@kiji-kinetics/commerce-client";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  PermissionRequiredPrompt,
  permissionRequiredOf,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import { Notice, StatusChip } from "@kiji-kinetics/ui/page-components";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  CommerceCollectionRow,
  CommercePublishedCollectionModel,
} from "./models";
import {
  patchCommerceListEntryStatus,
  updateCommerceBoardPresence,
  type CommercePresenceTransport,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  PurchaseRequestDrawer,
  purchaseRequestRowSummary,
} from "./purchasing-controls";
import {
  CommerceBoardEntryDrawer,
  CommerceBoardList,
  type CommerceBoardListFact,
  type CommerceBoardListRow,
} from "./board-list";
import {
  boardRowSummary,
  commerceBoardFact,
  commerceBoardFactText,
  commerceBoardLaneChip,
  commerceBoardLaneOptions,
  commerceBoardListLane,
  findListEntryDefinition,
  renderCommerceBoardLaneOption,
  type CommerceBoardLaneOption,
} from "./board-rows";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import type {
  CommerceBoardDragPreview,
  CommerceBoardPresenceEntry,
  CommerceBoardPresenceSelection,
} from "@kiji-kinetics/commerce-control-api";
import type {
  CommerceBoardInteraction,
  CommerceBoardMoveIntent,
  CommerceEntityPlaneRouteProps,
} from "./entity-plane-types";
import { entityResourceLink } from "./entity-dossier";
import {
  incrementCommerceRefreshRevision,
  unchangedCommerceWatchCleanup,
} from "./entity-plane-shared";
import {
  ENTITY_PLANE_MESSAGES,
  entityPlaneText,
  type EntityPlaneText,
} from "./entity-plane-messages";
import { commerceCollectionName, commerceOptionLabel } from "./presentation";

export function renderCommerceCollectionBoard(
  model: CommercePublishedCollectionModel,
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  interaction: CommerceBoardInteraction,
): React.ReactNode {
  const text = entityPlaneText().board;
  const board = model.board;
  if (board === null)
    return <p className="empty-state commerce-empty">{text.noConfiguration}</p>;
  const laneOptions = commerceBoardLaneOptions(model);
  if (laneOptions.length === 0)
    return <p className="empty-state commerce-empty">{text.laneNotStatus}</p>;
  const cardAttributeIds = board.configuration.cardAttributeIds;
  return (
    <>
      <CommerceBoardPresence model={model} interaction={interaction} />
      <CommerceBoardList
        shown={interaction.shown}
        label={
          model.view === null
            ? text.fallbackLabel
            : commerceCollectionName(String(model.view.viewId), model.view.name)
        }
        lanes={laneOptions.map(commerceBoardListLane)}
        rows={laneOptions.flatMap(
          commerceBoardListRows.bind(
            null,
            model,
            resourceHref,
            interaction,
            laneOptions,
            cardAttributeIds,
          ),
        )}
      />
    </>
  );
}

function commerceBoardListRows(
  model: CommercePublishedCollectionModel,
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  interaction: CommerceBoardInteraction,
  laneOptions: readonly CommerceBoardLaneOption[],
  cardAttributeIds: readonly AttributeDefinitionId[],
  lane: CommerceBoardLaneOption,
): readonly CommerceBoardListRow[] {
  return lane.rows.map(
    commerceBoardListRow.bind(
      null,
      model,
      resourceHref,
      interaction,
      laneOptions,
      cardAttributeIds,
      lane,
    ),
  );
}

/**
 * One entry of a board view as a list row. A purchase request shows its
 * supplier, amount, due day and owner; another board shows its first card
 * fact under the name and the next three as columns.
 */
function commerceBoardListRow(
  model: CommercePublishedCollectionModel,
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  interaction: CommerceBoardInteraction,
  laneOptions: readonly CommerceBoardLaneOption[],
  cardAttributeIds: readonly AttributeDefinitionId[],
  lane: CommerceBoardLaneOption,
  row: CommerceCollectionRow,
): CommerceBoardListRow {
  const text = commerceBoardFactText.bind(null, model, interaction.names, row);
  const purchasing = model.list?.listId === REPLENISHMENT_QUEUE_LIST_ID;
  const summary = purchasing
    ? purchaseRequestRowSummary(row.entry, text)
    : boardRowSummary(cardAttributeIds, text);
  return {
    key: `${String(row.entry.listId)}:${String(row.entry.entryId)}`,
    laneId: lane.id,
    recordId: String(row.entry.entryId),
    name: row.entity.displayName,
    secondary: summary.secondary,
    columns: summary.columns,
    laneTag: <StatusChip status={commerceBoardLaneChip(model, row, lane)} />,
    drawer: renderCommerceBoardEntryDrawer.bind(
      null,
      model,
      resourceHref,
      interaction,
      laneOptions,
      cardAttributeIds.map(
        commerceBoardFact.bind(null, model, interaction.names, row),
      ),
      purchasing,
      lane.id,
      row,
    ),
  };
}

function renderCommerceBoardEntryDrawer(
  model: CommercePublishedCollectionModel,
  resourceHref: CommerceEntityPlaneRouteProps["resourceHref"],
  interaction: CommerceBoardInteraction,
  laneOptions: readonly CommerceBoardLaneOption[],
  facts: readonly CommerceBoardListFact[],
  purchasing: boolean,
  laneId: string,
  row: CommerceCollectionRow,
  open: boolean,
  close: () => void,
): React.ReactNode {
  const href = entityResourceLink(resourceHref, row.entity);
  const laneControl =
    interaction.canOperate && interaction.mutate !== undefined ? (
      <Select.Root
        items={laneOptions.map(commerceOptionItem)}
        value={laneId}
        disabled={commerceBoardIntentBlocksMutation(interaction.intent)}
        onValueChange={moveCommerceBoardEntryFromDrawer.bind(
          null,
          close,
          model,
          interaction,
          row.entry,
          row.entity.displayName,
        )}
      >
        <Select.Trigger
          aria-label={entityPlaneText().board.moveToLane(
            row.entity.displayName,
          )}
        >
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {laneOptions.map(renderCommerceBoardLaneOption)}
        </Select.Popup>
      </Select.Root>
    ) : null;
  return purchasing ? (
    <PurchaseRequestDrawer
      open={open}
      close={close}
      model={model}
      row={row}
      href={href}
      facts={facts}
      laneControl={laneControl}
      organisationId={interaction.organisationId}
      canOperate={interaction.canOperate}
      mutate={interaction.mutate}
      refresh={interaction.refresh}
    />
  ) : (
    <CommerceBoardEntryDrawer
      open={open}
      close={close}
      title={row.entity.displayName}
      href={href}
      facts={facts}
      laneControl={laneControl}
    />
  );
}

/** A lane change closes the drawer, so its outcome shows above the list. */
function moveCommerceBoardEntryFromDrawer(
  close: () => void,
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  entry: CommerceListEntry,
  label: string,
  value: string | null,
): void {
  if (value === null) return;
  close();
  selectCommerceBoardLane(model, interaction, entry, label, value);
}

function CommerceBoardPresence(
  props: Readonly<{
    model: CommercePublishedCollectionModel;
    interaction: CommerceBoardInteraction;
  }>,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES).board;
  const [entries, setEntries] = React.useState<
    readonly CommerceBoardPresenceEntry[]
  >([]);
  React.useEffect(
    commerceBoardPresenceEffect.bind(
      null,
      props.model,
      props.interaction,
      setEntries,
    ),
    [
      props.model.list?.listId,
      props.model.view?.viewId,
      props.interaction.organisationId,
      props.interaction.presence,
      props.interaction.intent,
    ],
  );
  if (props.interaction.presence === undefined || entries.length === 0)
    return null;
  return (
    <aside
      className="commerce-board-presence"
      aria-label={text.connectedOperators}
    >
      <span>{text.connected}</span>
      <ul>{entries.map(renderCommerceBoardPresenceEntry.bind(null, text))}</ul>
    </aside>
  );
}

function commerceBoardPresenceEffect(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  setEntries: React.Dispatch<
    React.SetStateAction<readonly CommerceBoardPresenceEntry[]>
  >,
): () => void {
  const transport = interaction.presence;
  if (transport === undefined) return unchangedCommerceWatchCleanup;
  const resourceKey = commerceBoardPresenceResourceKey(model);
  const selection = commerceBoardPresenceSelection(interaction.intent);
  const dragPreview = commerceBoardDragPreview(interaction.intent);
  const update = updateCommerceBoardPresenceState.bind(
    null,
    interaction.organisationId,
    resourceKey,
    selection,
    dragPreview,
    transport,
    setEntries,
  );
  void update();
  const interval = setInterval(update, 10_000);
  return clearCommerceBoardPresenceInterval.bind(null, interval);
}

async function updateCommerceBoardPresenceState(
  organisationId: string,
  resourceKey: string,
  selection: CommerceBoardPresenceSelection,
  dragPreview: CommerceBoardDragPreview,
  transport: CommercePresenceTransport,
  setEntries: React.Dispatch<
    React.SetStateAction<readonly CommerceBoardPresenceEntry[]>
  >,
): Promise<void> {
  try {
    setEntries(
      await updateCommerceBoardPresence(
        organisationId,
        resourceKey,
        selection,
        dragPreview,
        transport,
      ),
    );
  } catch {
    setEntries([]);
  }
}

function clearCommerceBoardPresenceInterval(
  interval: ReturnType<typeof setInterval>,
): void {
  clearInterval(interval);
}

function commerceBoardPresenceResourceKey(
  model: CommercePublishedCollectionModel,
): string {
  return model.view === null
    ? `commerce_list:${String(model.list?.listId ?? "unknown")}`
    : `saved_commerce_view:${String(model.view.viewId)}`;
}

function commerceBoardPresenceSelection(
  intent: CommerceBoardMoveIntent,
): CommerceBoardPresenceSelection {
  switch (intent.kind) {
    case "dragging":
    case "saving":
    case "approval_requested":
    case "stale":
    case "failed":
      return {
        kind: "list_entry",
        entryId: intent.entryId,
        listId: intent.listId,
      };
    case "idle":
    case "saved":
      return { kind: "none" };
    default:
      return assertNever(intent, "Unhandled commerce graph value");
  }
}

function commerceBoardDragPreview(
  intent: CommerceBoardMoveIntent,
): CommerceBoardDragPreview {
  switch (intent.kind) {
    case "dragging":
      return { kind: "moving", entryId: intent.entryId, desiredStatusId: null };
    case "saving":
    case "stale":
    case "failed":
      return {
        kind: "moving",
        entryId: intent.entryId,
        desiredStatusId: intent.desiredStatus,
      };
    case "approval_requested":
      return { kind: "idle" };
    case "idle":
    case "saved":
      return { kind: "idle" };
    default:
      return assertNever(intent, "Unhandled commerce graph value");
  }
}

function renderCommerceBoardPresenceEntry(
  text: EntityPlaneText["board"],
  entry: CommerceBoardPresenceEntry,
): React.ReactNode {
  const activity =
    entry.dragPreview.kind === "moving" ? text.changingLane : text.viewing;
  return (
    <li key={entry.userId}>
      <span aria-hidden="true">
        {commercePresenceInitial(entry.displayName)}
      </span>
      {entry.displayName} · {activity}
    </li>
  );
}

function commercePresenceInitial(displayName: string): string {
  return Array.from(displayName)[0]?.toUpperCase() ?? "?";
}

function commerceStatusOptionLabel(
  model: CommercePublishedCollectionModel,
  statusAttributeId: AttributeDefinitionId,
  statusOptionId: string,
): string {
  if (model.list === null) return statusOptionId;
  const definition = findListEntryDefinition(
    model.list.entryAttributeDefinitions,
    statusAttributeId,
  );
  if (definition?.definition.kind.kind !== "status") return statusOptionId;
  for (const option of definition.definition.kind.options) {
    if (option.id === statusOptionId) return commerceOptionLabel(option);
  }
  return statusOptionId;
}

export function selectCommerceTableStatus(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  entry: CommerceListEntry,
  label: string,
  statusAttributeId: AttributeDefinitionId,
  value: string | null,
): void {
  if (value === null) return;
  void moveCommerceListEntryStatus(
    model,
    interaction,
    entry,
    label,
    statusAttributeId,
    value,
    false,
  );
}

function selectCommerceBoardLane(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  entry: CommerceListEntry,
  label: string,
  value: string | null,
): void {
  if (value === null) return;
  void moveCommerceBoardEntry(model, interaction, entry, label, value, false);
}

async function moveCommerceBoardEntry(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  entry: CommerceListEntry,
  label: string,
  desiredStatus: string,
  allowPendingIntent: boolean,
): Promise<void> {
  if (model.board === null) return;
  await moveCommerceListEntryStatus(
    model,
    interaction,
    entry,
    label,
    model.board.configuration.laneAttributeId,
    desiredStatus,
    allowPendingIntent,
  );
}

async function moveCommerceListEntryStatus(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
  entry: CommerceListEntry,
  label: string,
  statusAttributeId: AttributeDefinitionId,
  desiredStatus: string,
  allowPendingIntent: boolean,
): Promise<void> {
  if (
    model.list === null ||
    interaction.mutate === undefined ||
    !interaction.canOperate ||
    (!allowPendingIntent &&
      commerceBoardIntentBlocksMutation(interaction.intent))
  )
    return;
  const desiredStatusLabel = commerceStatusOptionLabel(
    model,
    statusAttributeId,
    desiredStatus,
  );
  interaction.setIntent({
    kind: "saving",
    entryId: String(entry.entryId),
    listId: String(entry.listId),
    entryRevision: entry.revision,
    merchantRevision: model.merchantRevision,
    statusAttributeId,
    desiredStatus,
    desiredStatusLabel,
    label,
  });
  try {
    const outcome = await patchCommerceListEntryStatus(
      interaction.organisationId,
      model.list,
      entry,
      statusAttributeId,
      desiredStatus,
      interaction.mutate,
    );
    switch (outcome.kind) {
      case "executed":
        interaction.setIntent({ kind: "saved", label, desiredStatusLabel });
        toast.success(entityPlaneText().board.moved(label, desiredStatusLabel));
        interaction.refresh(incrementCommerceRefreshRevision);
        return;
      case "approval_requested":
        interaction.setIntent({
          kind: "approval_requested",
          entryId: String(entry.entryId),
          listId: String(entry.listId),
          entryRevision: entry.revision,
          merchantRevision: model.merchantRevision,
          statusAttributeId,
          desiredStatus,
          desiredStatusLabel,
          label,
          action: outcome.action,
        });
        return;
      default:
        return assertNever(outcome, "Unhandled commerce graph value");
    }
  } catch (error) {
    const intent = {
      entryId: String(entry.entryId),
      listId: String(entry.listId),
      entryRevision: entry.revision,
      merchantRevision: model.merchantRevision,
      statusAttributeId,
      desiredStatus,
      desiredStatusLabel,
      label,
    } as const;
    if (
      error instanceof ControlApiError &&
      error.kind === "commerce_revision_conflict"
    ) {
      interaction.setIntent({ kind: "stale", ...intent });
      interaction.refresh(incrementCommerceRefreshRevision);
      return;
    }
    const permission = permissionRequiredOf(error);
    const text = entityPlaneText().board;
    interaction.setIntent({
      kind: "failed",
      ...intent,
      message:
        permission !== null
          ? text.movingNeedsPermission(label)
          : error instanceof Error
            ? error.message
            : text.notChanged,
      permission,
    });
  }
}

export function renderCommerceListEntryStatusIntent(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
): React.ReactNode {
  const intent = interaction.intent;
  const { sentences, board: text } = entityPlaneText();
  if (intent.kind === "approval_requested") {
    return (
      <Notice tone="neutral" announcement="none">
        {sentences(
          text.approvalRequested(intent.label, intent.desiredStatusLabel),
          text.reviewInOperations,
        )}
      </Notice>
    );
  }
  if (intent.kind !== "stale" && intent.kind !== "failed") return null;
  const retry = retryCommerceListEntryStatus.bind(null, model, interaction);
  const actions = renderCommerceIntentActions(
    text.retry,
    retry,
    text.discard,
    discardCommerceListEntryStatus.bind(null, interaction),
  );
  if (intent.kind === "stale") {
    return (
      <Notice tone="warning" announcement="none">
        {sentences(
          text.changedElsewhere(intent.label),
          text.reviewAndRetry(intent.desiredStatusLabel),
        )}
        {actions}
      </Notice>
    );
  }
  return (
    <Notice tone="warning" announcement="none">
      {intent.message}
      {intent.permission != null && (
        <PermissionRequiredPrompt
          organisationId={interaction.organisationId}
          permission={intent.permission}
          action={text.moving(intent.label)}
          grantScope={entityPlaneText().forThisEntry}
          onAllowed={retry}
          language={portalLanguage()}
          onClose={closeCommerceListEntryPermission.bind(
            null,
            interaction,
            intent,
          )}
        />
      )}
      {actions}
    </Notice>
  );
}

/** The two buttons of a change that did not apply: try it again, or drop it. */
export function renderCommerceIntentActions(
  retryLabel: string,
  retry: () => void,
  discardLabel: string,
  discard: () => void,
): React.ReactNode {
  return (
    <span className="commerce-board-intent-actions">
      <button type="button" onClick={retry}>
        {retryLabel}
      </button>
      <button type="button" onClick={discard}>
        {discardLabel}
      </button>
    </span>
  );
}

function retryCommerceListEntryStatus(
  model: CommercePublishedCollectionModel,
  interaction: CommerceBoardInteraction,
): void {
  const intent = interaction.intent;
  if (intent.kind !== "stale" && intent.kind !== "failed") return;
  const row = model.rows.find(
    (candidate) =>
      String(candidate.entry.entryId) === intent.entryId &&
      String(candidate.entry.listId) === intent.listId,
  );
  if (row === undefined) {
    interaction.setIntent({
      ...intent,
      kind: "failed",
      message: entityPlaneText().board.entryGone,
    });
    return;
  }
  void moveCommerceListEntryStatus(
    model,
    interaction,
    row.entry,
    intent.label,
    intent.statusAttributeId,
    intent.desiredStatus,
    true,
  );
}

function discardCommerceListEntryStatus(
  interaction: CommerceBoardInteraction,
): void {
  interaction.setIntent({ kind: "idle" });
}

/** Keeps the failed move, so that Retry change stays, without the prompt. */
function closeCommerceListEntryPermission(
  interaction: CommerceBoardInteraction,
  intent: Variant<CommerceBoardMoveIntent, "failed">,
): void {
  interaction.setIntent({ ...intent, permission: null });
}

export function commerceListEntryStatusAnnouncement(
  intent: CommerceBoardMoveIntent,
): string {
  const { sentences, board: text } = entityPlaneText();
  switch (intent.kind) {
    case "idle":
      return "";
    case "saved":
      return text.changed(intent.label, intent.desiredStatusLabel);
    case "dragging":
      return text.chooseLane(intent.label);
    case "saving":
      return text.changing(intent.label, intent.desiredStatusLabel);
    case "approval_requested":
      return text.approvalRequested(intent.label, intent.desiredStatusLabel);
    case "stale":
      return sentences(
        text.changedElsewhere(intent.label),
        text.changePreserved(intent.desiredStatusLabel),
      );
    case "failed":
      return intent.message;
    default:
      return assertNever(intent, "Unhandled commerce graph value");
  }
}

export function commerceBoardIntentBlocksMutation(
  intent: CommerceBoardMoveIntent,
): boolean {
  switch (intent.kind) {
    case "idle":
    case "saved":
      return false;
    case "dragging":
    case "saving":
    case "approval_requested":
    case "stale":
    case "failed":
      return true;
    default:
      return assertNever(intent, "Unhandled commerce graph value");
  }
}
