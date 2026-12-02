import React from "react";

import type {
  AgentOperationsSnapshot,
  AgentPublishedResourceMetadata,
  OperationalArea,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import { readPublishedCommerceResources } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  MutationFeedback,
  type AgentOperationMutationState,
  type AgentOperationSubmitter,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Notice } from "@kiji-kinetics/ui/page-components";
import { Select } from "@kiji-kinetics/ui/select";
import {
  closeWhenCreated,
  renderChoiceItem,
  type ChoiceItem,
} from "./agent-console";

/*
 * The operational areas section of Workspace settings: the areas of the
 * workspace and the responsibility scopes that each one holds.
 */

const MESSAGES = defineMessages({
  en: {
    title: "Operational areas",
    intro: "Each area groups agent work and the records it covers.",
    publishScope: "Publish scope",
    createArea: "Create area",
    noAreas: "No operational areas yet.",
    name: "Name",
    purpose: "Purpose",
    publishScopeTitle: "Publish a responsibility scope",
    loadingResources: "Loading published commerce resources…",
    publicationUnavailable:
      "Responsibility publication is unavailable until current commerce metadata can be verified.",
    chooseResource:
      "Choose a resource from the current published Commerce metadata. Relationships and list entries remain read-only until they are already published.",
    operationalArea: "Operational area",
    publishedResource: "Published resource",
    selectPublishedResource: "Select a published resource",
    entityTypes: "Entity types",
    commerceLists: "Commerce Lists",
    savedViews: "Saved views",
    noScopes: "No scopes",
    /** Between the scopes of one area. */
    scopeSeparator: ", ",
    archivedScope: (scope: string) => `${scope} (archived)`,
    scope: {
      entityType: (id: string) => `Entity type · ${id}`,
      relationship: (id: string) => `Relationship · ${id}`,
      commerceList: (id: string) => `Commerce List · ${id}`,
      commerceListEntry: (id: string) => `Commerce List entry · ${id}`,
      savedView: (id: string) => `Saved view · ${id}`,
    },
  },
  ja: {
    title: "業務エリア",
    intro: "各エリアは、エージェントの作業と、その作業が扱う記録をまとめます。",
    publishScope: "担当範囲を公開",
    createArea: "エリアを作成",
    noAreas: "業務エリアはまだありません。",
    name: "名前",
    purpose: "目的",
    publishScopeTitle: "担当範囲を公開",
    loadingResources: "公開済みの販売リソースを読み込んでいます…",
    publicationUnavailable:
      "現在の販売メタデータを確認できるまで、担当範囲は公開できません。",
    chooseResource:
      "公開中の販売メタデータからリソースを選んでください。関係とリストの項目は、公開されるまで読み取り専用です。",
    operationalArea: "業務エリア",
    publishedResource: "公開済みのリソース",
    selectPublishedResource: "公開済みのリソースを選択",
    entityTypes: "エンティティの種類",
    commerceLists: "販売リスト",
    savedViews: "保存したビュー",
    noScopes: "担当範囲なし",
    scopeSeparator: "、",
    archivedScope: (scope) => `${scope}（アーカイブ済み）`,
    scope: {
      entityType: (id) => `エンティティの種類 · ${id}`,
      relationship: (id) => `関係 · ${id}`,
      commerceList: (id) => `販売リスト · ${id}`,
      commerceListEntry: (id) => `販売リストの項目 · ${id}`,
      savedView: (id) => `保存したビュー · ${id}`,
    },
  },
});

type AreasMessages = (typeof MESSAGES)["en"];

type OperationalAreasProps = Readonly<{
  organisationId: string;
  snapshot: AgentOperationsSnapshot;
  submit: AgentOperationSubmitter;
  mutation: AgentOperationMutationState;
  canConfigure: boolean;
}>;

type AreasDrawer = "none" | "area" | "scope";

const AREA_CREATE_FORM_KEY = "area-create";
const SCOPE_PUBLISH_FORM_KEY = "responsibility-scope-publish";

/**
 * The operational areas of the workspace, each with the responsibility
 * scopes that it holds. Workspace settings shows it to an owner or admin.
 */
export function OperationalAreasSection(
  props: OperationalAreasProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const busy = props.mutation.kind === "submitting";
  const [drawer, setDrawer] = React.useState<AreasDrawer>("none");
  const [metadata, setMetadata] =
    React.useState<PublishedResourceMetadataState>({ kind: "loading" });
  React.useEffect(
    loadPublishedResourceMetadata.bind(
      null,
      props.organisationId,
      props.canConfigure,
      setMetadata,
    ),
    [props.organisationId, props.canConfigure],
  );
  const close = (): void => setDrawer("none");
  const activeArea = props.snapshot.areas.some(
    (area) => area.lifecycle === "active",
  );
  return (
    <section className="portal-band" aria-labelledby="operational-areas-title">
      <div className="section-heading">
        <div>
          <h2 id="operational-areas-title">{messages.title}</h2>
          <p>{messages.intro}</p>
        </div>
        {props.canConfigure ? (
          <div className="operational-areas-actions">
            <button
              type="button"
              disabled={!activeArea}
              onClick={() => setDrawer("scope")}
            >
              {messages.publishScope}
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => setDrawer("area")}
            >
              {messages.createArea}
            </button>
          </div>
        ) : null}
      </div>
      {drawer === "none" ? (
        <>
          <MutationFeedback
            mutation={props.mutation}
            formKey={AREA_CREATE_FORM_KEY}
          />
          <MutationFeedback
            mutation={props.mutation}
            formKey={SCOPE_PUBLISH_FORM_KEY}
          />
        </>
      ) : null}
      {props.snapshot.areas.length === 0 ? (
        <p className="empty-state">{messages.noAreas}</p>
      ) : (
        <ul className="agent-rows">
          {props.snapshot.areas.map(
            renderArea.bind(
              null,
              messages,
              props.snapshot.responsibilityScopes,
            ),
          )}
        </ul>
      )}
      <SideDrawer
        open={props.canConfigure && drawer === "area"}
        title={messages.createArea}
        close={close}
        footer={
          <>
            <MutationFeedback
              mutation={props.mutation}
              formKey={AREA_CREATE_FORM_KEY}
            />
            <button
              type="submit"
              form={AREA_CREATE_FORM_KEY}
              className="primary-button"
              disabled={busy}
            >
              {messages.createArea}
            </button>
          </>
        }
      >
        <form
          id={AREA_CREATE_FORM_KEY}
          className="side-drawer-body stacked-form"
          onSubmit={submitArea.bind(null, props.submit, close)}
        >
          <label>
            <span>{messages.name}</span>
            <input name="name" required minLength={2} />
          </label>
          <label>
            <span>{messages.purpose}</span>
            <input name="purpose" required minLength={2} />
          </label>
        </form>
      </SideDrawer>
      <SideDrawer
        open={props.canConfigure && drawer === "scope"}
        title={messages.publishScopeTitle}
        close={close}
        footer={
          <>
            <MutationFeedback
              mutation={props.mutation}
              formKey={SCOPE_PUBLISH_FORM_KEY}
            />
            <button
              type="submit"
              form={SCOPE_PUBLISH_FORM_KEY}
              className="primary-button"
              disabled={
                busy ||
                metadata.kind !== "ready" ||
                !hasAuthorablePublishedResource(metadata.metadata)
              }
            >
              {messages.publishScope}
            </button>
          </>
        }
      >
        {renderResponsibilityScopePublication(props, messages, metadata, close)}
      </SideDrawer>
    </section>
  );
}

function submitArea(
  submit: AgentOperationSubmitter,
  close: () => void,
  event: React.FormEvent<HTMLFormElement>,
): void {
  void submit(AREA_CREATE_FORM_KEY, "create_area", event).then(
    closeWhenCreated.bind(null, close),
  );
}

type PublishedResourceMetadataState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; metadata: AgentPublishedResourceMetadata }>
  | Readonly<{ kind: "failed" }>;

function loadPublishedResourceMetadata(
  organisationId: string,
  canConfigure: boolean,
  setMetadata: React.Dispatch<
    React.SetStateAction<PublishedResourceMetadataState>
  >,
): () => void {
  let cancelled = false;
  if (!canConfigure) return stopPublishedResourceMetadataLoad;
  void readPublishedCommerceResources(organisationId)
    .then((metadata) => {
      if (!cancelled) setMetadata({ kind: "ready", metadata });
    })
    .catch(() => {
      if (!cancelled) setMetadata({ kind: "failed" });
    });
  return () => {
    cancelled = true;
  };
}

function stopPublishedResourceMetadataLoad(): void {}

function renderResponsibilityScopePublication(
  props: OperationalAreasProps,
  messages: AreasMessages,
  state: PublishedResourceMetadataState,
  close: () => void,
): React.ReactNode {
  if (!props.canConfigure) return null;
  switch (state.kind) {
    case "loading":
      return (
        <div className="side-drawer-body">
          <Notice tone="neutral" announcement="polite">
            {messages.loadingResources}
          </Notice>
        </div>
      );
    case "failed":
      return (
        <div className="side-drawer-body">
          <Notice tone="warning" announcement="polite">
            {messages.publicationUnavailable}
          </Notice>
        </div>
      );
    case "ready":
      return (
        <ResponsibilityScopePublicationForm
          metadata={state.metadata}
          areas={props.snapshot.areas}
          submit={props.submit}
          close={close}
          messages={messages}
        />
      );
    default:
      return assertNever(state, "Unhandled agent console view");
  }
}

function ResponsibilityScopePublicationForm(props: {
  readonly metadata: AgentPublishedResourceMetadata;
  readonly areas: readonly OperationalArea[];
  readonly submit: AgentOperationSubmitter;
  readonly close: () => void;
  readonly messages: AreasMessages;
}): React.ReactNode {
  const { messages } = props;
  const areas = props.areas
    .filter((area) => area.lifecycle === "active")
    .map((area) => ({ value: area.areaId, label: area.name }));
  const entityTypes = props.metadata.entityTypes.map(entityTypeItem);
  const lists = props.metadata.lists.map(commerceListItem);
  const views = props.metadata.views.map(savedViewItem);
  return (
    <form
      id={SCOPE_PUBLISH_FORM_KEY}
      className="side-drawer-body stacked-form"
      onSubmit={submitResponsibilityScope.bind(
        null,
        props.submit,
        props.close,
        props.metadata,
      )}
    >
      <p>{messages.chooseResource}</p>
      <label>
        <span>{messages.operationalArea}</span>
        <Select.Root
          name="areaId"
          required
          items={areas}
          defaultValue={areas[0]?.value ?? null}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{areas.map(renderChoiceItem)}</Select.Popup>
        </Select.Root>
      </label>
      <label>
        <span>{messages.publishedResource}</span>
        <Select.Root
          name="resourceKey"
          required
          items={[...entityTypes, ...lists, ...views]}
          defaultValue={null}
        >
          <Select.Trigger>
            <Select.Value placeholder={messages.selectPublishedResource} />
          </Select.Trigger>
          <Select.Popup>
            <Select.Group>
              <Select.GroupLabel>{messages.entityTypes}</Select.GroupLabel>
              {entityTypes.map(renderChoiceItem)}
            </Select.Group>
            <Select.Group>
              <Select.GroupLabel>{messages.commerceLists}</Select.GroupLabel>
              {lists.map(renderChoiceItem)}
            </Select.Group>
            <Select.Group>
              <Select.GroupLabel>{messages.savedViews}</Select.GroupLabel>
              {views.map(renderChoiceItem)}
            </Select.Group>
          </Select.Popup>
        </Select.Root>
      </label>
    </form>
  );
}

function submitResponsibilityScope(
  submit: AgentOperationSubmitter,
  close: () => void,
  metadata: AgentPublishedResourceMetadata,
  event: React.FormEvent<HTMLFormElement>,
): void {
  void submit(SCOPE_PUBLISH_FORM_KEY, "publish_responsibility_scope", event, {
    publishedResources: metadata,
  }).then(closeWhenCreated.bind(null, close));
}

function entityTypeItem(
  entityType: AgentPublishedResourceMetadata["entityTypes"][number],
): ChoiceItem {
  const prefix = `entity_type:${entityType.origin}:${String(entityType.typeId)}`;
  return {
    value: prefix,
    label: `${entityType.origin} · ${String(entityType.typeId)}`,
  };
}

function commerceListItem(
  list: AgentPublishedResourceMetadata["lists"][number],
): ChoiceItem {
  return { value: `commerce_list:${String(list.listId)}`, label: list.name };
}

function savedViewItem(
  view: AgentPublishedResourceMetadata["views"][number],
): ChoiceItem {
  return { value: `saved_selector:${String(view.viewId)}`, label: view.name };
}

function hasAuthorablePublishedResource(
  metadata: AgentPublishedResourceMetadata,
): boolean {
  return (
    metadata.entityTypes.length > 0 ||
    metadata.lists.length > 0 ||
    metadata.views.length > 0
  );
}

/** A published scope is its label; an archived one says so. */
function responsibilityScopeText(
  messages: AreasMessages,
  record: AgentOperationsSnapshot["responsibilityScopes"][number],
): string {
  const label = responsibilityScopeLabel(messages, record.scope);
  return record.lifecycle === "published"
    ? label
    : messages.archivedScope(label);
}

function responsibilityScopeLabel(
  messages: AreasMessages,
  scope: AgentOperationsSnapshot["responsibilityScopes"][number]["scope"],
): string {
  switch (scope.kind) {
    case "entity_type":
      return messages.scope.entityType(
        `${scope.entityTypeId.origin}:${String(scope.entityTypeId.typeId)}`,
      );
    case "relationship":
      return messages.scope.relationship(
        String(scope.relationship.relationshipId),
      );
    case "commerce_list":
      return messages.scope.commerceList(scope.listId);
    case "commerce_list_entry":
      return messages.scope.commerceListEntry(
        `${scope.entry.listId}:${scope.entry.entryId}`,
      );
    case "saved_selector":
      return messages.scope.savedView(
        `${String(scope.selector.selectorId)}@${Number(scope.selector.revision)}`,
      );
    default:
      return assertNever(scope, "Unhandled agent console view");
  }
}

/** An area is one row: its name, its purpose and its scopes. */
function renderArea(
  messages: AreasMessages,
  scopes: AgentOperationsSnapshot["responsibilityScopes"],
  area: OperationalArea,
): React.ReactNode {
  const areaScopes = scopes.filter((record) => record.areaId === area.areaId);
  const facts = [
    area.purpose,
    areaScopes.length === 0
      ? messages.noScopes
      : areaScopes
          .map(responsibilityScopeText.bind(null, messages))
          .join(messages.scopeSeparator),
  ];
  if (area.lifecycle !== "active") facts.push(formatLifecycle(area.lifecycle));
  return (
    <li className="agent-row" key={area.areaId}>
      <div className="agent-row-main">
        <h3>{area.name}</h3>
        <p>{facts.join(" · ")}</p>
      </div>
    </li>
  );
}
