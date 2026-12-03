import React from "react";
import { Plus } from "lucide-react";

import type { CommerceWebhookSubscriptionV1 } from "@kiji-kinetics/commerce-client";
import {
  WEBHOOK_PREVIOUS_SECRET_HOURS,
  isWebhookUrl,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  Button,
  ConfirmInPlace,
  EmptyState,
  ShownOnceSecret,
  SideDrawer,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import {
  addWebhook,
  changeWebhook,
  readWebhooks,
  showWebhookSecret,
  webhookErrorMessage,
  type ChangedWebhook,
  type WebhookChange,
} from "./requests";
import { DrawerFailure, DrawerForm } from "../drawer-form";
import "@kiji-kinetics/area-integrations-contract/ui/features/vault/styles.css";
import "./styles.css";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  EVENT_GROUP_TOPICS,
  WEBHOOK_MESSAGES,
  type WebhookText,
} from "./webhook-messages";

/** The events that the form offers. Sous Chef can also name one exact event. */
const EVERY_EVENT = "*";

/** What the drawer shows. A secret lives only in the `secret` state. */
type Drawer =
  | Readonly<{ kind: "view"; subscriptionId: string }>
  | Readonly<{ kind: "add"; url: string; topics: readonly string[] }>
  | Readonly<{ kind: "rotate"; subscriptionId: string; hours: string }>
  | Readonly<{
      kind: "secret";
      subscriptionId: string;
      secret: string | null;
    }>;

type Write =
  | Readonly<{ kind: "add"; url: string; topics: readonly string[] }>
  | Readonly<{
      kind: "change";
      webhook: ChangedWebhook;
      change: WebhookChange;
    }>;

/**
 * The webhooks of the shop's own systems (Plan 98): an owner or admin adds
 * one, restarts a failing one, changes its secret and deletes it. A new secret
 * shows one time, in the drawer that asked for it.
 */
export function WebhooksRoute(
  props: Readonly<{ organisationId: string; canManage: boolean }>,
): React.ReactNode {
  const text = useMessages(WEBHOOK_MESSAGES);
  return props.canManage ? (
    <Webhooks organisationId={props.organisationId} />
  ) : (
    <div className="vault-page">
      <EmptyState title={text.ownersOnly} />
    </div>
  );
}

function Webhooks(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(WEBHOOK_MESSAGES);
  const list = useLatestRead(
    React.useCallback(() => readWebhooks(organisationId), [organisationId]),
  );
  const [drawer, setDrawer] = React.useState<Drawer | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const write = useMutation(
    (input: Write, idempotencyKey: string) =>
      input.kind === "add"
        ? addWebhook(
            organisationId,
            { url: input.url, topics: input.topics },
            idempotencyKey,
          )
        : changeWebhook(
            organisationId,
            input.webhook,
            input.change,
            idempotencyKey,
          ),
    list.reload,
  );
  const reveal = useMutation(
    (webhook: ChangedWebhook) => showWebhookSecret(organisationId, webhook),
    list.reload,
  );
  const busy =
    write.state("webhook").kind === "running" ||
    reveal.state("secret").kind === "running";

  const open = (next: Drawer | null): void => {
    setDrawer(next);
    setFailure(null);
  };
  const close = (): void => {
    if (!busy) open(null);
  };
  /** Shows a secret that nobody read yet. A failed read leaves it unshown. */
  const show = async (webhook: ChangedWebhook): Promise<void> => {
    const { subscriptionId } = webhook;
    setFailure(null);
    const shown = await reveal.run("secret", webhook);
    if (shown.kind === "done")
      open({ kind: "secret", subscriptionId, secret: shown.value });
    if (shown.kind === "failed") {
      setDrawer({ kind: "view", subscriptionId });
      setFailure(webhookErrorMessage(shown.error));
    }
  };
  /** Runs a change. An add and a rotation then show the new secret. */
  const submit = async (input: Write): Promise<void> => {
    setFailure(null);
    const done = await write.run("webhook", input);
    if (done.kind === "failed") setFailure(webhookErrorMessage(done.error));
    if (done.kind !== "done") return;
    if (input.kind === "change" && input.change.change === "deletion")
      open(null);
    else if (input.kind === "add" || input.change.change === "secret-rotation")
      await show(done.value);
  };

  const webhooks = list.read.kind === "ready" ? list.read.value : [];
  const shown =
    drawer === null || drawer.kind === "add"
      ? undefined
      : webhooks.find((webhook) => webhook.id === drawer.subscriptionId);
  const add = (
    <Button
      variant="primary"
      onClick={() => open({ kind: "add", url: "", topics: ["order.*"] })}
    >
      <Plus size={16} aria-hidden="true" />
      {text.addWebhook}
    </Button>
  );
  return (
    <div className="vault-page">
      <div className="vault-toolbar">
        {webhooks.length > 0 ? <div className="vault-add">{add}</div> : null}
      </div>
      {list.read.kind === "loading" ? (
        <p className="vault-loading">{text.loading}</p>
      ) : list.read.kind === "failed" ? (
        <div className="vault-load-failed" role="alert">
          <p>{webhookErrorMessage(list.read.error)}</p>
          <Button variant="secondary" onClick={() => void list.retry()}>
            {text.tryAgain}
          </Button>
        </div>
      ) : webhooks.length === 0 ? (
        <EmptyState title={text.none} actions={add} />
      ) : (
        <ul className="vault-list" aria-label={text.listLabel}>
          {webhooks.map((webhook) => (
            <li key={webhook.id}>
              <button
                type="button"
                className="vault-row"
                aria-current={shown?.id === webhook.id ? "true" : undefined}
                onClick={() =>
                  open({ kind: "view", subscriptionId: webhook.id })
                }
              >
                <span className="vault-row-text">
                  <span className="vault-row-title">{webhook.url}</span>
                  <span className="vault-row-detail">
                    {eventsText(text, webhook.topics)}
                    {postsText(text, webhook)}
                  </span>
                </span>
                <WebhookState text={text} webhook={webhook} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <SideDrawer
        open={drawer !== null}
        title={drawerTitle(text, drawer)}
        close={close}
        className="vault-drawer"
        dialogRef={dialog}
      >
        {drawer === null ? null : drawer.kind === "add" ? (
          <AddForm
            text={text}
            draft={drawer}
            busy={busy}
            failure={failure}
            onChange={setDrawer}
            onSubmit={() => {
              if (!isWebhookUrl(drawer.url.trim())) setFailure(text.urlInvalid);
              else if (drawer.topics.length === 0) setFailure(text.chooseEvent);
              else
                void submit({
                  kind: "add",
                  url: drawer.url.trim(),
                  topics: drawer.topics,
                });
            }}
            onCancel={close}
          />
        ) : drawer.kind === "secret" ? (
          <div className="side-drawer-body">
            <ShownOnceSecret
              secret={drawer.secret}
              label={text.secretTitle}
              note={text.secretNote}
              gone={text.secretGone}
              onLeave={() => open(null)}
            />
            <div className="vault-actions">
              <Button variant="primary" onClick={() => open(null)}>
                {text.done}
              </Button>
            </div>
          </div>
        ) : shown === undefined ? (
          <div className="side-drawer-body">
            <DrawerFailure message={failure} />
            {list.read.kind === "ready" ? <p>{text.notListed}</p> : null}
          </div>
        ) : drawer.kind === "rotate" ? (
          <RotateForm
            text={text}
            url={shown.url}
            draft={drawer}
            busy={busy}
            failure={failure}
            onChange={setDrawer}
            onSubmit={(keepPreviousSecretHours) =>
              void submit({
                kind: "change",
                webhook: target(shown),
                change: { change: "secret-rotation", keepPreviousSecretHours },
              })
            }
            onInvalid={() =>
              setFailure(text.hoursInvalid(WEBHOOK_PREVIOUS_SECRET_HOURS))
            }
            onCancel={() => open({ kind: "view", subscriptionId: shown.id })}
          />
        ) : (
          <div className="side-drawer-body">
            <WebhookDetails text={text} webhook={shown} />
            <DrawerFailure message={failure} />
            <div className="vault-actions">
              {shown.secretUnshown ? (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void show(target(shown))}
                >
                  {text.showSecret}
                </Button>
              ) : null}
              {shown.state === "failing" ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void submit({
                      kind: "change",
                      webhook: target(shown),
                      change: { change: "restart" },
                    })
                  }
                >
                  {text.restart}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  open({
                    kind: "rotate",
                    subscriptionId: shown.id,
                    hours: String(WEBHOOK_PREVIOUS_SECRET_HOURS),
                  })
                }
              >
                {text.newSecretMenu}
              </Button>
              <ConfirmInPlace
                key={shown.id}
                label={text.deleteMenu}
                question={text.deleteQuestion}
                consequence={text.deleteConsequence}
                confirmLabel={text.deleteConfirm}
                busy={busy}
                onConfirm={() =>
                  submit({
                    kind: "change",
                    webhook: target(shown),
                    change: { change: "deletion" },
                  })
                }
              />
            </div>
          </div>
        )}
      </SideDrawer>
    </div>
  );
}

function AddForm(
  props: Readonly<{
    text: WebhookText;
    draft: Variant<Drawer, "add">;
    busy: boolean;
    failure: string | null;
    onChange: (draft: Drawer) => void;
    onSubmit: () => void;
    onCancel: () => void;
  }>,
): React.ReactNode {
  const { draft, busy, text } = props;
  const every = draft.topics.includes(EVERY_EVENT);
  return (
    <DrawerForm
      busy={busy}
      failure={props.failure}
      submitLabel={busy ? text.adding : text.addWebhook}
      onSubmit={props.onSubmit}
      onCancel={props.onCancel}
    >
      <div className="vault-field">
        <label htmlFor="webhook-url">{text.address}</label>
        <input
          id="webhook-url"
          type="url"
          value={draft.url}
          maxLength={2_000}
          placeholder="https://shop.example/hooks/kiji"
          autoComplete="off"
          spellCheck={false}
          aria-describedby="webhook-url-hint"
          onChange={(event) =>
            props.onChange({ ...draft, url: event.currentTarget.value })
          }
        />
        <p className="vault-field-hint" id="webhook-url-hint">
          {text.urlHint}
        </p>
      </div>
      <fieldset className="vault-field-group">
        <legend>{text.events}</legend>
        <div className="vault-checks">
          <EventChoice
            label={text.everyEvent}
            checked={every}
            onChange={(checked) =>
              props.onChange({ ...draft, topics: checked ? [EVERY_EVENT] : [] })
            }
          />
          {EVENT_GROUP_TOPICS.map((topic) => (
            <EventChoice
              key={topic}
              label={text.eventGroups[topic]}
              checked={every || draft.topics.includes(topic)}
              disabled={every}
              onChange={(checked) =>
                props.onChange({
                  ...draft,
                  topics: checked
                    ? [...draft.topics, topic]
                    : draft.topics.filter((item) => item !== topic),
                })
              }
            />
          ))}
        </div>
      </fieldset>
    </DrawerForm>
  );
}

function EventChoice(
  props: Readonly<{
    label: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (checked: boolean) => void;
  }>,
): React.ReactNode {
  return (
    <label className="vault-check">
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span>{props.label}</span>
    </label>
  );
}

function RotateForm(
  props: Readonly<{
    text: WebhookText;
    url: string;
    draft: Variant<Drawer, "rotate">;
    busy: boolean;
    failure: string | null;
    onChange: (draft: Drawer) => void;
    onSubmit: (hours: number) => void;
    onInvalid: () => void;
    onCancel: () => void;
  }>,
): React.ReactNode {
  const { draft, text } = props;
  const submit = (): void => {
    const hours = /^\d{1,2}$/u.test(draft.hours) ? Number(draft.hours) : NaN;
    if (hours <= WEBHOOK_PREVIOUS_SECRET_HOURS) props.onSubmit(hours);
    else props.onInvalid();
  };
  return (
    <DrawerForm
      busy={props.busy}
      failure={props.failure}
      submitLabel={props.busy ? text.changing : text.makeSecret}
      onSubmit={submit}
      onCancel={props.onCancel}
    >
      <p className="vault-secret-note">{props.url}</p>
      <div className="vault-field">
        <label htmlFor="webhook-hours">{text.hoursLabel}</label>
        <input
          id="webhook-hours"
          type="number"
          inputMode="numeric"
          min={0}
          max={WEBHOOK_PREVIOUS_SECRET_HOURS}
          step={1}
          value={draft.hours}
          aria-describedby="webhook-hours-hint"
          onChange={(event) =>
            props.onChange({ ...draft, hours: event.currentTarget.value })
          }
        />
        <p className="vault-field-hint" id="webhook-hours-hint">
          {text.hoursHint}
        </p>
      </div>
    </DrawerForm>
  );
}

function WebhookState(
  props: Readonly<{
    text: WebhookText;
    webhook: CommerceWebhookSubscriptionV1;
  }>,
): React.ReactNode {
  const { webhook, text } = props;
  if (webhook.state === "failing")
    return (
      <span className="webhook-state webhook-state-failing">
        {text.failing}
      </span>
    );
  return webhook.secretUnshown ? (
    <span className="webhook-state">{text.secretNotRead}</span>
  ) : null;
}

function WebhookDetails(
  props: Readonly<{
    text: WebhookText;
    webhook: CommerceWebhookSubscriptionV1;
  }>,
): React.ReactNode {
  const { webhook, text } = props;
  const rows: readonly (readonly [string, string])[] = [
    [text.address, webhook.url],
    [text.events, eventsText(text, webhook.topics)],
    [
      text.state,
      webhook.state === "failing" ? text.failingDetail : text.active,
    ],
    [
      text.posts,
      text.postCounts(webhook.delivered, webhook.pending, webhook.failedEvents),
    ],
    ...(webhook.secretUnshown
      ? [[text.secret, text.secretUnread] as const]
      : []),
    ...(webhook.previousSecretExpiresAt === null
      ? []
      : [
          [
            text.oldSecret,
            text.stillSigns(formatMoment(webhook.previousSecretExpiresAt)),
          ] as const,
        ]),
    [text.added, formatMoment(webhook.createdAt)],
  ];
  return (
    <dl className="vault-details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function drawerTitle(text: WebhookText, drawer: Drawer | null): string {
  switch (drawer?.kind) {
    case "add":
      return text.addWebhook;
    case "rotate":
      return text.newSecretTitle;
    case "secret":
      return text.secretTitle;
    case "view":
      return text.webhook;
    case undefined:
      return "";
  }
}

function target(webhook: CommerceWebhookSubscriptionV1): ChangedWebhook {
  return { subscriptionId: webhook.id, revision: webhook.revision };
}

function eventsText(text: WebhookText, topics: readonly string[]): string {
  const groups: Readonly<Record<string, string | undefined>> = text.eventGroups;
  return topics.includes(EVERY_EVENT)
    ? text.everyEvent
    : text.list(topics.map((topic) => groups[topic] ?? topic));
}

/** The posts that did not arrive, for the list row. */
function postsText(
  text: WebhookText,
  webhook: CommerceWebhookSubscriptionV1,
): string {
  return [
    webhook.pending === 0 ? "" : text.waiting(webhook.pending),
    webhook.failedEvents === 0 ? "" : text.failed(webhook.failedEvents),
  ].join("");
}

function formatMoment(at: string): string {
  return new Date(at).toLocaleString(portalLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
