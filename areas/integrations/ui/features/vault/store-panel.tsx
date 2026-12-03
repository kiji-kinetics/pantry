import React from "react";
import { Eye, EyeOff } from "lucide-react";
import type {
  VaultEvent,
  VaultEventKind,
  VaultItemView,
  VaultStoreView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import type { VaultTransport } from "./api";
import type { Variant } from "@kiji-kinetics/type-utils";
import { INTEGRATIONS_MESSAGES } from "../integrations/integrations-messages";
import {
  formatVaultDate,
  VAULT_MESSAGES,
  type VaultMessages,
} from "./vault-messages";

/** The vaults that a token reaches, when the person must choose one. */
export type OnePasswordVaultChoice = Readonly<{
  vaultId: string;
  title: string;
  itemCount: number;
}>;

/** One quiet line: where items live, and a way to change it. */
export function StoreLine(props: {
  readonly store: VaultStoreView;
  readonly canManage: boolean;
  readonly openStore: () => void;
}): React.ReactNode {
  const { store } = props;
  const messages = useMessages(VAULT_MESSAGES);
  return (
    <div className="vault-store-line">
      <p>
        {store.kind === "pantry" ? (
          messages.storedInKijiVault
        ) : (
          <>
            {messages.storedInOnePassword}
            <strong>{store.vaultTitle}</strong>
            {store.reachable ? null : (
              <span className="vault-store-warning">
                {" "}
                {messages.onePasswordSilent}
              </span>
            )}
          </>
        )}
      </p>
      {props.canManage ? (
        <Button variant="link" onClick={props.openStore}>
          {messages.manageStorage}
        </Button>
      ) : null}
    </div>
  );
}

/** The drawer form that connects a 1Password service account. */
export function ConnectForm(props: {
  readonly token: string;
  readonly vaults: readonly OnePasswordVaultChoice[] | null;
  readonly vaultId: string | null;
  readonly busy: boolean;
  readonly failure: string | null;
  readonly change: (
    patch: Readonly<{ token?: string; vaultId?: string | null }>,
  ) => void;
  readonly submit: () => void;
  readonly cancel: () => void;
}): React.ReactNode {
  const messages = useMessages(VAULT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const [revealed, setRevealed] = React.useState(false);
  return (
    <form
      className="side-drawer-body"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        props.submit();
      }}
    >
      <ol className="vault-steps">
        <li>{messages.createServiceAccount}</li>
        <li>{messages.pasteToken}</li>
      </ol>
      <div className="vault-field">
        <label htmlFor="vault-onepassword-token">{messages.tokenLabel}</label>
        <div className="vault-password">
          <input
            id="vault-onepassword-token"
            type={revealed ? "text" : "password"}
            value={props.token}
            autoComplete="off"
            spellCheck={false}
            placeholder="ops_…"
            onChange={(event) =>
              props.change({ token: event.currentTarget.value })
            }
          />
          <button
            type="button"
            className="icon-button"
            aria-label={revealed ? messages.hideToken : messages.showToken}
            aria-pressed={revealed}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? (
              <EyeOff size={18} aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
      {props.vaults === null ? null : (
        <fieldset className="vault-field-group">
          <legend>{messages.chooseVault}</legend>
          {props.vaults.map((vault) => (
            <label key={vault.vaultId} className="vault-choice">
              <input
                type="radio"
                name="vault-onepassword-vault"
                value={vault.vaultId}
                checked={props.vaultId === vault.vaultId}
                onChange={() => props.change({ vaultId: vault.vaultId })}
              />
              <span>
                <span className="vault-row-title">{vault.title}</span>
                <span className="vault-row-detail">
                  {messages.itemCount(vault.itemCount)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="vault-secret-note">{messages.tokenNote}</p>
      {props.failure === null ? null : (
        <p className="vault-failure" role="alert">
          {props.failure}
        </p>
      )}
      <div className="vault-actions">
        <Button
          variant="primary"
          type="submit"
          disabled={
            props.busy ||
            props.token.trim() === "" ||
            (props.vaults !== null && props.vaultId === null)
          }
        >
          {props.busy ? shared.connecting : shared.connect}
        </Button>
        <Button variant="secondary" onClick={props.cancel}>
          {shared.cancel}
        </Button>
      </div>
    </form>
  );
}

/** The connected store: move items, disconnect, and the store's history. */
export function StoreDetails(props: {
  readonly store: Variant<VaultStoreView, "onepassword">;
  readonly items: readonly VaultItemView[];
  readonly busy: boolean;
  readonly failure: string | null;
  readonly move: (to: "onepassword" | "pantry") => void;
  readonly disconnect: () => void;
  readonly organisationId: string;
  readonly transport: VaultTransport;
}): React.ReactNode {
  const pantryCount = props.items.filter(
    (item) => item.store === "pantry",
  ).length;
  const onePasswordCount = props.items.length - pantryCount;
  const messages = useMessages(VAULT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  return (
    <div className="side-drawer-body">
      <dl className="vault-details">
        <div>
          <dt>{messages.onePasswordVault}</dt>
          <dd>{props.store.vaultTitle}</dd>
        </div>
        <div>
          <dt>{messages.connectedOn}</dt>
          <dd>{formatVaultDate(props.store.connectedAt)}</dd>
        </div>
        <div>
          <dt>{messages.items}</dt>
          <dd>{messages.itemSplit(onePasswordCount, pantryCount)}</dd>
        </div>
      </dl>
      {props.failure === null ? null : (
        <p className="vault-failure" role="alert">
          {props.failure}
        </p>
      )}
      <div className="vault-actions">
        {pantryCount > 0 ? (
          <Button
            variant="primary"
            disabled={props.busy}
            onClick={() => props.move("onepassword")}
          >
            {props.busy
              ? messages.moving
              : messages.moveToOnePassword(pantryCount)}
          </Button>
        ) : null}
        {onePasswordCount > 0 ? (
          <Button
            variant="secondary"
            disabled={props.busy}
            onClick={() => props.move("pantry")}
          >
            {messages.moveToKijiVault}
          </Button>
        ) : null}
        <ConfirmInPlace
          label={messages.disconnectOnePassword}
          question={messages.disconnectOnePasswordQuestion}
          consequence={messages.disconnectOnePasswordConsequence}
          confirmLabel={props.busy ? shared.disconnecting : shared.disconnect}
          busy={props.busy}
          onConfirm={props.disconnect}
        />
      </div>
      <History
        organisationId={props.organisationId}
        transport={props.transport}
        itemId={null}
      />
    </div>
  );
}

/** The audit log of one item, or of the whole Vault. */
export function History(props: {
  readonly organisationId: string;
  readonly transport: VaultTransport;
  readonly itemId: string | null;
}): React.ReactNode {
  const messages = useMessages(VAULT_MESSAGES);
  const [events, setEvents] = React.useState<
    readonly VaultEvent[] | "loading" | "failed"
  >("loading");
  React.useEffect(() => {
    let current = true;
    setEvents("loading");
    props.transport.events(props.organisationId, props.itemId).then(
      (loaded) => {
        if (current) setEvents(loaded);
      },
      () => {
        if (current) setEvents("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [props.organisationId, props.transport, props.itemId]);
  return (
    <section className="vault-history" aria-label={messages.history}>
      <h3>{messages.history}</h3>
      {events === "loading" ? (
        <p className="vault-field-hint">{messages.loading}</p>
      ) : events === "failed" ? (
        <p className="vault-field-hint">{messages.historyUnavailable}</p>
      ) : events.length === 0 ? (
        <p className="vault-field-hint">{messages.noHistory}</p>
      ) : (
        <ol>
          {events.map((event) => (
            <li key={event.eventId}>
              <span>{eventLabel(event, props.itemId === null, messages)}</span>
              <time dateTime={new Date(event.at).toISOString()}>
                {formatVaultDate(event.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function eventLabel(
  event: VaultEvent,
  withItem: boolean,
  messages: VaultMessages,
): string {
  const text = eventText(event.kind, event.store, messages.events);
  return withItem && event.itemLabel !== null
    ? `${text}: ${event.itemLabel}`
    : text;
}

function eventText(
  kind: VaultEventKind,
  store: VaultEvent["store"],
  words: VaultMessages["events"],
): string {
  switch (kind) {
    case "item_added":
      return store === "onepassword"
        ? words.item_added_onepassword
        : words.item_added;
    case "item_removed":
      return store === "onepassword"
        ? words.item_removed_onepassword
        : words.item_removed;
    case "item_moved":
      return store === "onepassword"
        ? words.item_moved_onepassword
        : words.item_moved;
    case "item_edited":
    case "sign_in_replaced":
    case "store_connected":
    case "store_disconnected":
      return words[kind];
    default:
      return assertNever(kind);
  }
}
