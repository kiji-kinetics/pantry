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

/** The events that the form offers. Sous Chef can also name one exact event. */
const EVENT_GROUPS: readonly Readonly<{ topic: string; label: string }>[] = [
  { topic: "order.*", label: "Orders" },
  { topic: "checkout.*", label: "Checkouts and payments" },
  { topic: "refund.*", label: "Refunds" },
  { topic: "return.*", label: "Returns" },
  { topic: "dispute.*", label: "Payment disputes" },
  { topic: "fulfillment.*", label: "Pickup and fulfillment" },
  { topic: "shipment.*", label: "Shipments" },
  { topic: "product.*", label: "Products" },
  { topic: "inventory.*", label: "Stock" },
  { topic: "customer.*", label: "Customers" },
  { topic: "discount.*", label: "Discounts" },
  { topic: "gift_card.*", label: "Gift cards" },
];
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
  return props.canManage ? (
    <Webhooks organisationId={props.organisationId} />
  ) : (
    <div className="vault-page">
      <EmptyState title="Webhooks are for owners and admins" />
    </div>
  );
}

function Webhooks(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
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
      Add webhook
    </Button>
  );
  return (
    <div className="vault-page">
      <div className="vault-toolbar">
        {webhooks.length > 0 ? <div className="vault-add">{add}</div> : null}
      </div>
      {list.read.kind === "loading" ? (
        <p className="vault-loading">Loading webhooks…</p>
      ) : list.read.kind === "failed" ? (
        <div className="vault-load-failed" role="alert">
          <p>{webhookErrorMessage(list.read.error)}</p>
          <Button variant="secondary" onClick={() => void list.retry()}>
            Try again
          </Button>
        </div>
      ) : webhooks.length === 0 ? (
        <EmptyState title="No webhooks" actions={add} />
      ) : (
        <ul className="vault-list" aria-label="Webhooks">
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
                    {eventsText(webhook.topics)}
                    {postsText(webhook)}
                  </span>
                </span>
                <WebhookState webhook={webhook} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <SideDrawer
        open={drawer !== null}
        title={drawerTitle(drawer)}
        close={close}
        className="vault-drawer"
        dialogRef={dialog}
      >
        {drawer === null ? null : drawer.kind === "add" ? (
          <AddForm
            draft={drawer}
            busy={busy}
            failure={failure}
            onChange={setDrawer}
            onSubmit={() => {
              if (!isWebhookUrl(drawer.url.trim()))
                setFailure(
                  "Give the full https address, such as https://shop.example/hooks.",
                );
              else if (drawer.topics.length === 0)
                setFailure("Choose at least one event.");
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
              label="Webhook secret"
              note="Copy this secret now, and put it in the system that gets the posts. Kiji Pantry cannot show it again."
              gone="Somebody read this secret before, or the webhook changed. If nobody has it, make a new secret."
              onLeave={() => open(null)}
            />
            <div className="vault-actions">
              <Button variant="primary" onClick={() => open(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : shown === undefined ? (
          <div className="side-drawer-body">
            <DrawerFailure message={failure} />
            {list.read.kind === "ready" ? (
              <p>This webhook is no longer listed.</p>
            ) : null}
          </div>
        ) : drawer.kind === "rotate" ? (
          <RotateForm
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
              setFailure(
                `Give a whole number of hours from 0 to ${WEBHOOK_PREVIOUS_SECRET_HOURS}.`,
              )
            }
            onCancel={() => open({ kind: "view", subscriptionId: shown.id })}
          />
        ) : (
          <div className="side-drawer-body">
            <WebhookDetails webhook={shown} />
            <DrawerFailure message={failure} />
            <div className="vault-actions">
              {shown.secretUnshown ? (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void show(target(shown))}
                >
                  Show the secret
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
                  Restart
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
                New secret…
              </Button>
              <ConfirmInPlace
                key={shown.id}
                label="Delete…"
                question="Delete this webhook?"
                consequence="The system at this address gets no more posts. Its waiting posts go too."
                confirmLabel="Delete webhook"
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
    draft: Variant<Drawer, "add">;
    busy: boolean;
    failure: string | null;
    onChange: (draft: Drawer) => void;
    onSubmit: () => void;
    onCancel: () => void;
  }>,
): React.ReactNode {
  const { draft, busy } = props;
  const every = draft.topics.includes(EVERY_EVENT);
  return (
    <DrawerForm
      busy={busy}
      failure={props.failure}
      submitLabel={busy ? "Adding…" : "Add webhook"}
      onSubmit={props.onSubmit}
      onCancel={props.onCancel}
    >
      <div className="vault-field">
        <label htmlFor="webhook-url">Address</label>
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
          The shop posts each event to this https address, with a signature.
        </p>
      </div>
      <fieldset className="vault-field-group">
        <legend>Events</legend>
        <div className="vault-checks">
          <EventChoice
            label="Every event"
            checked={every}
            onChange={(checked) =>
              props.onChange({ ...draft, topics: checked ? [EVERY_EVENT] : [] })
            }
          />
          {EVENT_GROUPS.map(({ topic, label }) => (
            <EventChoice
              key={topic}
              label={label}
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
  const { draft } = props;
  const submit = (): void => {
    const hours = /^\d{1,2}$/u.test(draft.hours) ? Number(draft.hours) : NaN;
    if (hours <= WEBHOOK_PREVIOUS_SECRET_HOURS) props.onSubmit(hours);
    else props.onInvalid();
  };
  return (
    <DrawerForm
      busy={props.busy}
      failure={props.failure}
      submitLabel={props.busy ? "Changing…" : "Make a new secret"}
      onSubmit={submit}
      onCancel={props.onCancel}
    >
      <p className="vault-secret-note">{props.url}</p>
      <div className="vault-field">
        <label htmlFor="webhook-hours">
          Hours that the old secret still signs
        </label>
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
          From 0 to 24. Until then, each post carries both signatures, so your
          system can change its secret without losing a post.
        </p>
      </div>
    </DrawerForm>
  );
}

function WebhookState(
  props: Readonly<{ webhook: CommerceWebhookSubscriptionV1 }>,
): React.ReactNode {
  const { webhook } = props;
  if (webhook.state === "failing")
    return <span className="webhook-state webhook-state-failing">Failing</span>;
  return webhook.secretUnshown ? (
    <span className="webhook-state">Secret not read</span>
  ) : null;
}

function WebhookDetails(
  props: Readonly<{ webhook: CommerceWebhookSubscriptionV1 }>,
): React.ReactNode {
  const { webhook } = props;
  const rows: readonly (readonly [string, string])[] = [
    ["Address", webhook.url],
    ["Events", eventsText(webhook.topics)],
    [
      "State",
      webhook.state === "failing"
        ? "Failing. Posts failed for 48 hours, so it gets no more posts until you restart it."
        : "Active",
    ],
    [
      "Posts",
      `${webhook.delivered} delivered, ${webhook.pending} waiting, ${webhook.failedEvents} failed`,
    ],
    ...(webhook.secretUnshown
      ? [
          [
            "Secret",
            "Nobody has read it yet. Kiji Pantry shows it one time.",
          ] as const,
        ]
      : []),
    ...(webhook.previousSecretExpiresAt === null
      ? []
      : [
          [
            "Old secret",
            `Still signs until ${formatMoment(webhook.previousSecretExpiresAt)}`,
          ] as const,
        ]),
    ["Added", formatMoment(webhook.createdAt)],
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

function drawerTitle(drawer: Drawer | null): string {
  switch (drawer?.kind) {
    case "add":
      return "Add webhook";
    case "rotate":
      return "New secret";
    case "secret":
      return "Webhook secret";
    case "view":
      return "Webhook";
    case undefined:
      return "";
  }
}

function target(webhook: CommerceWebhookSubscriptionV1): ChangedWebhook {
  return { subscriptionId: webhook.id, revision: webhook.revision };
}

function eventsText(topics: readonly string[]): string {
  return topics.includes(EVERY_EVENT)
    ? "Every event"
    : topics
        .map(
          (topic) =>
            EVENT_GROUPS.find((group) => group.topic === topic)?.label ?? topic,
        )
        .join(", ");
}

/** The posts that did not arrive, for the list row. */
function postsText(webhook: CommerceWebhookSubscriptionV1): string {
  return [
    webhook.pending === 0 ? "" : ` · ${webhook.pending} waiting`,
    webhook.failedEvents === 0 ? "" : ` · ${webhook.failedEvents} failed`,
  ].join("");
}

function formatMoment(at: string): string {
  return new Date(at).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
