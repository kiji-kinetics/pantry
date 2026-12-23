import { type PortalPageTab } from "@kiji-kinetics/control-api";
import {
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { KeyRound, KeySquare, Plus, UserRound, Vault } from "lucide-react";
import type {
  VaultItemCommand,
  VaultItemCreate,
  VaultItemKind,
  VaultItemResult,
  VaultItemView,
  VaultStoreView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";

import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  Button,
  ConfirmInPlace,
  EmptyState,
  SearchField,
  SideDrawer,
} from "@kiji-kinetics/ui/index";
import { VAULT_TRANSPORT, vaultErrorMessage, type VaultTransport } from "./api";
import {
  checkContactDraft,
  checkLoginDraft,
  ContactForm,
  contactDraftOf,
  countryName,
  emptyContactDraft,
  emptyLoginDraft,
  hostOf,
  LoginForm,
  loginDraftOf,
  type ContactDraft,
  type FieldErrors,
  type LoginDraft,
  type LoginFormPart,
} from "./item-form";
import {
  isPlainApiKey,
  keyStatusLabel,
  vaultKeyText,
  type VaultKeyView,
} from "./keys";
import {
  ConnectForm,
  History,
  StoreDetails,
  StoreLine,
  type OnePasswordVaultChoice,
} from "./store-panel";
import {
  formatVaultDate,
  VAULT_MESSAGES,
  type VaultMessages,
} from "./vault-messages";
import { INTEGRATIONS_MESSAGES } from "../integrations/integrations-messages";
import "@kiji-kinetics/area-integrations-contract/ui/features/vault/styles.css";

type Tab = "all" | VaultItemKind | "api_key";

/** What the drawer shows. Forms keep their draft until saved or closed. */
type Drawer =
  | Readonly<{ kind: "view"; itemId: string }>
  | Readonly<{
      kind: "login_form";
      itemId: string | null;
      part: LoginFormPart;
      draft: LoginDraft;
    }>
  | Readonly<{
      kind: "contact_form";
      itemId: string | null;
      draft: ContactDraft;
    }>
  | Readonly<{ kind: "key"; itemId: null; keyId: string }>
  | Readonly<{ kind: "store"; itemId: null }>
  | Readonly<{
      kind: "connect";
      itemId: null;
      token: string;
      vaults: readonly OnePasswordVaultChoice[] | null;
      vaultId: string | null;
    }>;

/** API keys load only for people who manage the Vault. */
type KeysState =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; keys: readonly VaultKeyView[] }>;

type LoadState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      store: VaultStoreView;
      items: readonly VaultItemView[];
    }>;

/** The name of each tab in the list of the pages, `PORTAL_PAGE_TABS`. */
const TAB_NAMES: Readonly<Record<Tab, PortalPageTab<"vault">>> = {
  all: "all",
  website_login: "logins",
  contact_profile: "contacts",
  api_key: "api-keys",
};
const TABS: readonly Tab[] = [
  "all",
  "website_login",
  "contact_profile",
  "api_key",
];

export function VaultRoute(props: {
  readonly organisationId: string;
  readonly canManage: boolean;
  /** Where Integrations manages a stored API key. */
  readonly integrationsHref?: string;
  /** Previews stand in for the Platform here. */
  readonly transport?: VaultTransport;
}): React.ReactNode {
  const { organisationId, transport = VAULT_TRANSPORT } = props;
  const messages = useMessages(VAULT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const { tryAgain } = shared;
  const [load, setLoad] = React.useState<LoadState>({ kind: "loading" });
  const [keys, setKeys] = React.useState<KeysState>(
    props.canManage ? { kind: "loading" } : { kind: "hidden" },
  );
  const initialDraft = React.useRef("");
  const [discard, setDiscard] = React.useState<"closed" | "confirming">(
    "closed",
  );
  const [query, setQuery] = React.useState("");
  const [tab, setTab] = React.useState<Tab>("all");
  const [drawer, setDrawer] = React.useState<Drawer | null>(null);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [failure, setFailure] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);

  const reload = React.useCallback(async (): Promise<void> => {
    try {
      const list = await transport.list(organisationId);
      setLoad({ kind: "ready", store: list.store, items: list.items });
    } catch (error) {
      setLoad({ kind: "failed", message: vaultErrorMessage(error) });
    }
  }, [organisationId, transport]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const reloadKeys = React.useCallback(async (): Promise<void> => {
    if (!props.canManage) return setKeys({ kind: "hidden" });
    try {
      setKeys({
        kind: "ready",
        keys: await transport.listKeys(organisationId),
      });
    } catch (error) {
      setKeys({ kind: "failed", message: vaultErrorMessage(error) });
    }
  }, [organisationId, props.canManage, transport]);

  React.useEffect(() => {
    void reloadKeys();
  }, [reloadKeys]);

  // A refused save takes the person to the first field to fix.
  React.useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    dialog.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?.focus();
  }, [errors]);

  const items = load.kind === "ready" ? load.items : [];
  const open = (next: Drawer | null): void => {
    initialDraft.current = draftValue(next);
    setDrawer(next);
    setErrors({});
    setFailure(null);
  };
  const close = closeDrawer.bind(
    null,
    busy,
    drawer,
    initialDraft.current,
    setDiscard,
    open,
  );

  const applyResult = (result: VaultItemResult, message: string): void => {
    if (load.kind === "ready") {
      const rest = load.items.filter((item) =>
        "item" in result
          ? item.itemId !== result.item.itemId
          : item.itemId !== result.removed,
      );
      setLoad({
        kind: "ready",
        store: load.store,
        items: "item" in result ? sortItems([...rest, result.item]) : rest,
      });
    }
    setNotice(message);
    open(
      "item" in result ? { kind: "view", itemId: result.item.itemId } : null,
    );
  };

  const submit = async (
    send: () => Promise<VaultItemResult>,
    message: string,
  ): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      applyResult(await send(), message);
    } catch (error) {
      setFailure(vaultErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (drawer === null || busy) return;
    const current =
      drawer.kind === "login_form" || drawer.kind === "contact_form"
        ? drawer.itemId === null
          ? null
          : (items.find((item) => item.itemId === drawer.itemId) ?? null)
        : null;
    if (drawer.kind === "login_form") {
      const checked = checkLoginDraft(drawer.draft, drawer.part, messages);
      if (!checked.ok) return setErrors(checked.errors);
      setErrors({});
      const login = checked.value;
      if (current === null) {
        const create: VaultItemCreate = { kind: "website_login", ...login };
        void submit(
          () => transport.create(organisationId, create),
          messages.loginSaved,
        );
        return;
      }
      const command: VaultItemCommand =
        drawer.part === "sign_in"
          ? {
              kind: "replace_sign_in",
              expectedRevision: current.revision,
              username: login.username,
              password: login.password,
            }
          : {
              kind: "edit_login",
              expectedRevision: current.revision,
              label: login.label,
              origins: login.origins,
            };
      void submit(
        () => transport.command(organisationId, current.itemId, command),
        drawer.part === "sign_in"
          ? messages.signInReplaced
          : messages.loginUpdated,
      );
      return;
    }
    if (drawer.kind === "contact_form") {
      const checked = checkContactDraft(drawer.draft, messages);
      if (!checked.ok) return setErrors(checked.errors);
      setErrors({});
      if (current === null) {
        const create: VaultItemCreate = {
          kind: "contact_profile",
          ...checked.value,
        };
        void submit(
          () => transport.create(organisationId, create),
          messages.contactSaved,
        );
        return;
      }
      const command: VaultItemCommand = {
        kind: "edit_contact",
        expectedRevision: current.revision,
        ...checked.value,
      };
      void submit(
        () => transport.command(organisationId, current.itemId, command),
        messages.contactUpdated,
      );
    }
  };

  const remove = (item: VaultItemView): void => {
    if (busy) return;
    void submit(
      () =>
        transport.command(organisationId, item.itemId, {
          kind: "remove",
          expectedRevision: item.revision,
        }),
      messages.itemRemovedNamed(item.label),
    );
  };

  const connect = async (form: Variant<Drawer, "connect">): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await transport.store(organisationId, {
        kind: "connect_onepassword",
        token: form.token.trim(),
        vaultId: form.vaultId,
      });
      if (result.kind === "choose_vault") {
        setDrawer({ ...form, vaults: result.vaults, vaultId: null });
        return;
      }
      setNotice(messages.onePasswordConnected);
      await reload();
      open({ kind: "store", itemId: null });
    } catch (error) {
      setFailure(vaultErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const changeStore = async (
    command:
      | Readonly<{ kind: "disconnect_onepassword" }>
      | Readonly<{
          kind: "move_items";
          to: "onepassword" | "pantry";
        }>,
  ): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await transport.store(organisationId, command);
      await reload();
      if (result.kind === "moved") {
        setNotice(messages.itemsMoved(result.moved, result.remaining));
        return;
      }
      setNotice(messages.onePasswordDisconnected);
      close();
    } catch (error) {
      setFailure(vaultErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const keyList = keys.kind === "ready" ? keys.keys : [];
  const counts = {
    all: items.length + keyList.length,
    api_key: keyList.length,
    website_login: items.filter((item) => item.kind === "website_login").length,
    contact_profile: items.filter((item) => item.kind === "contact_profile")
      .length,
  };
  const filteredItems = items.filter(matchesItem.bind(null, query));
  const filteredKeys = keyList.filter(matchesKey.bind(null, query, messages));
  const shown =
    tab === "all"
      ? filteredItems
      : tab === "api_key"
        ? []
        : filteredItems.filter((item) => item.kind === tab);
  const shownKeys = tab === "all" || tab === "api_key" ? filteredKeys : [];
  const openKey =
    drawer?.kind === "key"
      ? (keyList.find((key) => key.keyId === drawer.keyId) ?? null)
      : null;
  const selected =
    drawer === null || drawer.itemId === null
      ? null
      : (items.find((item) => item.itemId === drawer.itemId) ?? null);

  useSurfacePlace({
    page: "vault",
    tab: {
      open: TAB_NAMES[tab],
      show: (name) =>
        setTab(TABS.find((each) => TAB_NAMES[each] === name) ?? "all"),
    },
    search: { words: query, write: setQuery },
    unsaved: draftValue(drawer) !== initialDraft.current,
  });
  // The label is the kind: a name of the Vault stays on this page.
  useSurfaceRecord(
    "vault",
    selected !== null
      ? {
          kind: "vault_item",
          id: selected.itemId,
          label: messages.tabs[selected.kind],
        }
      : openKey !== null
        ? {
            kind: "vault_key",
            id: openKey.keyId,
            label: messages.tabs.api_key,
          }
        : null,
  );

  // Where items live is a quiet line under the lists.
  const storeLine =
    load.kind === "ready" ? (
      <StoreLine
        store={load.store}
        canManage={props.canManage}
        openStore={() => {
          setNotice(null);
          open(
            load.store.kind === "pantry"
              ? {
                  kind: "connect",
                  itemId: null,
                  token: "",
                  vaults: null,
                  vaultId: null,
                }
              : { kind: "store", itemId: null },
          );
        }}
      />
    ) : null;
  const storeLineAbove =
    load.kind === "ready" &&
    load.store.kind === "onepassword" &&
    !load.store.reachable;
  return (
    <div className="vault-page">
      {/* A store that does not answer is a warning, so it stays above. */}
      {storeLineAbove ? storeLine : null}
      <div className="vault-toolbar">
        <div
          className="vault-tabs"
          role="group"
          aria-label={messages.showItems}
        >
          {TABS.map((value) => (
            <button
              key={value}
              type="button"
              className="vault-tab"
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
            >
              {messages.tabs[value]}
              <span className="vault-tab-count">{counts[value]}</span>
            </button>
          ))}
        </div>
        {load.kind === "ready" &&
        counts[tab] === 0 &&
        (tab !== "api_key" || keys.kind === "ready") ? null : (
          <VaultAddActions
            tab={tab}
            canManage={props.canManage}
            integrationsHref={props.integrationsHref ?? null}
            open={open}
          />
        )}
      </div>
      <SearchField
        size="lg"
        label={messages.searchVault}
        placeholder={messages.searchPlaceholder}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <p className="vault-notice" role="status">
        {notice}
      </p>
      {load.kind === "loading" ? (
        <p className="vault-loading">{messages.loadingVault}</p>
      ) : load.kind === "failed" ? (
        <div className="vault-load-failed" role="alert">
          <p>{load.message}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setLoad({ kind: "loading" });
              void reload();
            }}
          >
            {tryAgain}
          </Button>
        </div>
      ) : tab === "api_key" && keys.kind !== "ready" ? (
        keys.kind === "loading" ? (
          <p className="vault-loading">{messages.loadingKeys}</p>
        ) : keys.kind === "failed" ? (
          <div className="vault-load-failed" role="alert">
            <p>{keys.message}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setKeys({ kind: "loading" });
                void reloadKeys();
              }}
            >
              {tryAgain}
            </Button>
          </div>
        ) : (
          <EmptyState
            icon={<KeySquare size={20} />}
            title={messages.keysForOwners}
            description={messages.keysForOwnersDetail}
          />
        )
      ) : shown.length === 0 && shownKeys.length === 0 ? (
        <EmptyState
          icon={
            tab === "api_key" ? <KeySquare size={20} /> : <Vault size={20} />
          }
          actions={
            query.trim() ? (
              <Button variant="secondary" onClick={() => setQuery("")}>
                {messages.clearSearch}
              </Button>
            ) : (
              <VaultAddActions
                tab={tab}
                canManage={props.canManage}
                integrationsHref={props.integrationsHref ?? null}
                open={open}
              />
            )
          }
          title={query.trim() ? messages.noMatches : messages.emptyTitles[tab]}
          description={
            query.trim()
              ? messages.tryAnotherSearch
              : tab === "api_key"
                ? messages.emptyKeys
                : props.canManage
                  ? tab === "contact_profile"
                    ? messages.emptyContacts
                    : messages.emptyLogins
                  : messages.emptyReadOnly
          }
        />
      ) : (
        <ul className="vault-list" aria-label={messages.vaultItems}>
          {shown.map((item) => (
            <li key={item.itemId}>
              <button
                type="button"
                className="vault-row"
                aria-current={
                  drawer?.itemId === item.itemId ? "true" : undefined
                }
                onClick={() => {
                  setNotice(null);
                  open({ kind: "view", itemId: item.itemId });
                }}
              >
                <span className="vault-row-icon" aria-hidden="true">
                  {item.kind === "website_login" ? (
                    <KeyRound size={16} />
                  ) : (
                    <UserRound size={16} />
                  )}
                </span>
                <span className="vault-row-text">
                  <span className="vault-row-title">{item.label}</span>
                  <span className="vault-row-detail">{rowDetail(item)}</span>
                </span>
              </button>
            </li>
          ))}
          {shownKeys.map((key) => {
            const text = vaultKeyText(key, messages);
            return (
              <li key={key.keyId}>
                <button
                  type="button"
                  className="vault-row"
                  aria-current={
                    drawer?.kind === "key" && drawer.keyId === key.keyId
                      ? "true"
                      : undefined
                  }
                  onClick={() => {
                    setNotice(null);
                    open({ kind: "key", itemId: null, keyId: key.keyId });
                  }}
                >
                  <span className="vault-row-icon" aria-hidden="true">
                    <KeySquare size={16} />
                  </span>
                  <span className="vault-row-text">
                    <span className="vault-row-title">{text.name}</span>
                    <span className="vault-row-detail">
                      {isPlainApiKey(key)
                        ? text.service
                        : `${text.service} · ${text.kind}`}
                    </span>
                  </span>
                  {key.status === "stored" ? null : (
                    <span className="vault-key-status">
                      {keyStatusLabel(key.status, messages, shared)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {storeLineAbove ? null : storeLine}
      <SideDrawer
        open={drawer !== null}
        title={
          drawer === null
            ? ""
            : drawer.kind === "key"
              ? openKey === null
                ? messages.keys.kinds.api_key
                : vaultKeyText(openKey, messages).name
              : drawer.kind === "connect"
                ? messages.connectOnePassword
                : drawer.kind === "store"
                  ? "1Password"
                  : drawerTitle(drawer, selected, messages)
        }
        close={close}
        className="vault-drawer"
        dialogRef={dialog}
      >
        {drawer === null ? null : (
          <>
            {drawer.kind === "connect" ? (
              <ConnectForm
                token={drawer.token}
                vaults={drawer.vaults}
                vaultId={drawer.vaultId}
                busy={busy}
                failure={failure}
                change={(patch) => setDrawer({ ...drawer, ...patch })}
                submit={() => void connect(drawer)}
                cancel={close}
              />
            ) : drawer.kind === "store" ? (
              load.kind === "ready" && load.store.kind === "onepassword" ? (
                <StoreDetails
                  store={load.store}
                  items={items}
                  busy={busy}
                  failure={failure}
                  move={(to) => void changeStore({ kind: "move_items", to })}
                  disconnect={() =>
                    void changeStore({ kind: "disconnect_onepassword" })
                  }
                  organisationId={organisationId}
                  transport={transport}
                />
              ) : (
                <p className="side-drawer-body">
                  {messages.onePasswordNotConnected}
                </p>
              )
            ) : drawer.kind === "key" ? (
              openKey === null ? (
                <p className="side-drawer-body">{messages.keyNotListed}</p>
              ) : (
                <KeyDetails
                  item={openKey}
                  integrationsHref={props.integrationsHref ?? null}
                />
              )
            ) : drawer.kind === "view" ? (
              selected === null ? (
                <p className="side-drawer-body">{messages.itemRemoved}</p>
              ) : (
                <ItemDetails
                  organisationId={organisationId}
                  transport={transport}
                  item={selected}
                  canManage={props.canManage}
                  busy={busy}
                  failure={failure}
                  open={open}
                  remove={remove}
                />
              )
            ) : (
              <form className="vault-edit-form" onSubmit={save} noValidate>
                <div className="side-drawer-body vault-form-scroll">
                  {drawer.kind === "login_form" ? (
                    <LoginForm
                      idPrefix="vault-login"
                      draft={drawer.draft}
                      part={drawer.part}
                      errors={errors}
                      change={(draft) => setDrawer({ ...drawer, draft })}
                    />
                  ) : (
                    <ContactForm
                      idPrefix="vault-contact"
                      draft={drawer.draft}
                      errors={errors}
                      change={(draft) => setDrawer({ ...drawer, draft })}
                    />
                  )}
                  {failure === null ? null : (
                    <p className="vault-failure" role="alert">
                      {failure}
                    </p>
                  )}
                </div>
                <div className="vault-actions vault-form-footer">
                  <Button variant="primary" type="submit" disabled={busy}>
                    {busy ? shared.saving : shared.save}
                  </Button>
                  <Button variant="secondary" onClick={close}>
                    {shared.cancel}
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </SideDrawer>
      <DiscardDialog state={discard} setState={setDiscard} open={open} />
    </div>
  );
}

function ItemDetails(props: {
  readonly organisationId: string;
  readonly transport: VaultTransport;
  readonly item: VaultItemView;
  readonly canManage: boolean;
  readonly busy: boolean;
  readonly failure: string | null;
  readonly open: (drawer: Drawer) => void;
  readonly remove: (item: VaultItemView) => void;
}): React.ReactNode {
  const { item } = props;
  const messages = useMessages(VAULT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  return (
    <div className="side-drawer-body">
      {item.kind === "website_login" ? (
        <LoginDetails item={item} messages={messages} />
      ) : (
        <ContactDetails item={item} messages={messages} />
      )}
      {item.store === "onepassword" ? (
        <p className="vault-field-hint">{messages.keptInOnePassword}</p>
      ) : null}
      {props.failure === null ? null : (
        <p className="vault-failure" role="alert">
          {props.failure}
        </p>
      )}
      {!props.canManage ? null : (
        <div className="vault-actions">
          <Button
            variant="secondary"
            disabled={props.busy}
            onClick={() =>
              props.open(
                item.kind === "website_login"
                  ? {
                      kind: "login_form",
                      itemId: item.itemId,
                      part: "details",
                      draft: loginDraftOf(item),
                    }
                  : {
                      kind: "contact_form",
                      itemId: item.itemId,
                      draft: contactDraftOf(item),
                    },
              )
            }
          >
            {messages.edit}
          </Button>
          {item.kind === "website_login" ? (
            <Button
              variant="secondary"
              disabled={props.busy}
              onClick={() =>
                props.open({
                  kind: "login_form",
                  itemId: item.itemId,
                  part: "sign_in",
                  draft: { ...loginDraftOf(item), password: "" },
                })
              }
            >
              {messages.replaceSignIn}
            </Button>
          ) : null}
          <ConfirmInPlace
            key={item.itemId}
            label={
              item.kind === "website_login"
                ? messages.removeLogin
                : messages.removeContact
            }
            question={
              item.kind === "website_login"
                ? messages.removeLoginQuestion
                : messages.removeContactQuestion
            }
            consequence={
              item.kind === "website_login"
                ? messages.removeLoginConsequence
                : messages.removeContactConsequence
            }
            confirmLabel={props.busy ? messages.removing : shared.remove}
            busy={props.busy}
            onConfirm={() => props.remove(item)}
          />
        </div>
      )}
      <History
        organisationId={props.organisationId}
        transport={props.transport}
        itemId={item.itemId}
      />
    </div>
  );
}

function LoginDetails(props: {
  readonly item: Variant<VaultItemView, "website_login">;
  readonly messages: VaultMessages;
}): React.ReactNode {
  const { item, messages } = props;
  return (
    <>
      <dl className="vault-details">
        <div>
          <dt>
            {item.origins.length === 1 ? messages.website : messages.websites}
          </dt>
          <dd>
            {item.origins.length === 0 ? (
              messages.noHttpsWebsite
            ) : (
              <ul className="vault-origins">
                {item.origins.map((origin) => (
                  <li key={origin}>{hostOf(origin)}</li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div>
          <dt>{messages.username}</dt>
          <dd>{item.username}</dd>
        </div>
        <div>
          <dt>{messages.password}</dt>
          <dd>{messages.savedOn(formatVaultDate(item.passwordUpdatedAt))}</dd>
        </div>
      </dl>
      <p className="vault-secret-note">
        {messages.loginSecretNote(
          item.origins.length === 1 ? hostOf(item.origins[0] ?? "") : null,
        )}
      </p>
    </>
  );
}

function ContactDetails(props: {
  readonly item: Variant<VaultItemView, "contact_profile">;
  readonly messages: VaultMessages;
}): React.ReactNode {
  const { contact } = props.item;
  const terms = props.messages.contact;
  const rows: readonly (readonly [string, React.ReactNode])[] = [
    [terms.fullName, contact.fullName],
    [terms.company, contact.company],
    [terms.email, contact.email],
    [terms.phone, contact.phone],
    [
      terms.address,
      contact.address === null ? null : (
        <address>
          {[
            contact.address.line1,
            contact.address.line2,
            [
              contact.address.city,
              contact.address.region,
              contact.address.postalCode,
            ]
              .filter((part) => part !== null && part !== "")
              .join(", "),
            countryName(contact.address.country),
          ]
            .filter((line) => line !== null && line !== "")
            .map((line) => (
              <span key={line}>{line}</span>
            ))}
        </address>
      ),
    ],
    [terms.taxRegistrationNumber, contact.taxRegistrationNumber],
  ];
  return (
    <dl className="vault-details">
      {rows
        .filter(([, value]) => value !== null)
        .map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function KeyDetails(props: {
  readonly item: VaultKeyView;
  readonly integrationsHref: string | null;
}): React.ReactNode {
  const { item } = props;
  const messages = useMessages(VAULT_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const text = vaultKeyText(item, messages);
  const href =
    props.integrationsHref === null
      ? null
      : item.integrationId === null
        ? props.integrationsHref
        : `${props.integrationsHref}?${new URLSearchParams({
            integration: item.integrationId,
            ...(item.accountId === null ? {} : { account: item.accountId }),
          }).toString()}`;
  return (
    <div className="side-drawer-body">
      <dl className="vault-details">
        <div>
          <dt>{messages.service}</dt>
          <dd>{text.service}</dd>
        </div>
        <div>
          <dt>{messages.type}</dt>
          <dd>{text.kind}</dd>
        </div>
        <div>
          <dt>{messages.status}</dt>
          <dd>
            {keyStatusLabel(item.status, messages, shared)}
            {item.changedAt === null
              ? null
              : ` · ${formatVaultDate(item.changedAt)}`}
          </dd>
        </div>
      </dl>
      <p className="vault-secret-note">
        {messages.keySecretNote(text.service)}
      </p>
      {href === null ? null : (
        <div className="vault-actions">
          <a className="vault-secondary" href={href}>
            {messages.manageInIntegrations}
          </a>
        </div>
      )}
    </div>
  );
}

function drawerTitle(
  drawer: Exclude<Drawer, { kind: "key" | "store" | "connect" }>,
  item: VaultItemView | null,
  messages: VaultMessages,
): string {
  switch (drawer.kind) {
    case "view":
      return item?.label ?? messages.vaultItem;
    case "login_form":
      return drawer.itemId === null
        ? messages.addLogin
        : drawer.part === "sign_in"
          ? messages.replaceSignIn
          : messages.editLogin;
    case "contact_form":
      return drawer.itemId === null
        ? messages.addContact
        : messages.editContact;
    default:
      return assertNever(drawer);
  }
}

function rowDetail(item: VaultItemView): string {
  switch (item.kind) {
    case "website_login": {
      const host =
        item.origins.length === 0 ? null : hostOf(item.origins[0] ?? "");
      return withStore(
        item,
        host === null || item.label === host
          ? item.username
          : `${item.username} · ${host}`,
      );
    }
    case "contact_profile":
      return withStore(
        item,
        [item.contact.fullName, item.contact.company]
          .filter((part) => part !== null)
          .join(", "),
      );
    default:
      return assertNever(item);
  }
}

function withStore(item: VaultItemView, detail: string): string {
  return item.store === "onepassword" ? `${detail} · 1Password` : detail;
}

function sortItems(items: readonly VaultItemView[]): readonly VaultItemView[] {
  return [...items].sort(
    (left, right) =>
      storeOrder(left) - storeOrder(right) ||
      kindOrder(left.kind) - kindOrder(right.kind) ||
      left.label.localeCompare(right.label, undefined, {
        sensitivity: "base",
      }) ||
      left.itemId.localeCompare(right.itemId),
  );
}

/** 1Password items first, then Pantry items, as the Platform lists them. */
function storeOrder(item: VaultItemView): number {
  return item.store === "onepassword" ? 0 : 1;
}

/** Logins first, as the Platform lists them. */
function kindOrder(kind: VaultItemKind): number {
  return kind === "website_login" ? 0 : 1;
}

function draftValue(drawer: Drawer | null): string {
  if (drawer?.kind === "login_form" || drawer?.kind === "contact_form")
    return JSON.stringify(drawer.draft);
  if (drawer?.kind === "connect") return drawer.token;
  return "";
}

function closeDrawer(
  busy: boolean,
  drawer: Drawer | null,
  initial: string,
  setDiscard: (state: "closed" | "confirming") => void,
  open: (drawer: Drawer | null) => void,
): void {
  if (busy) return;
  if (draftValue(drawer) !== initial) {
    setDiscard("confirming");
    return;
  }
  open(null);
}

function matchesItem(query: string, item: VaultItemView): boolean {
  return `${item.label} ${rowDetail(item)} ${item.kind === "website_login" ? item.origins.join(" ") : ""}`
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}

function matchesKey(
  query: string,
  messages: VaultMessages,
  key: VaultKeyView,
): boolean {
  const text = vaultKeyText(key, messages);
  return `${text.name} ${text.service}`
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}

function openLogin(open: (drawer: Drawer) => void): void {
  open({
    kind: "login_form",
    itemId: null,
    part: "all",
    draft: emptyLoginDraft(),
  });
}

function openContact(open: (drawer: Drawer) => void): void {
  open({ kind: "contact_form", itemId: null, draft: emptyContactDraft() });
}

function VaultAddActions(props: {
  readonly tab: Tab;
  readonly canManage: boolean;
  readonly integrationsHref: string | null;
  readonly open: (drawer: Drawer) => void;
}): React.ReactNode {
  const messages = useMessages(VAULT_MESSAGES);
  if (!props.canManage) return null;
  if (props.tab === "api_key")
    return props.integrationsHref === null ? null : (
      <a className="vault-primary" href={props.integrationsHref}>
        {messages.manageIntegrations}
      </a>
    );
  return (
    <div className="vault-add">
      {props.tab === "contact_profile" ? null : (
        <Button variant="primary" onClick={openLogin.bind(null, props.open)}>
          <Plus size={16} aria-hidden="true" />
          {messages.addLogin}
        </Button>
      )}
      {props.tab === "website_login" ? null : (
        <Button
          variant={props.tab === "contact_profile" ? "primary" : "secondary"}
          onClick={openContact.bind(null, props.open)}
        >
          {messages.addContact}
        </Button>
      )}
    </div>
  );
}

function keepDraft(setState: (state: "closed" | "confirming") => void): void {
  setState("closed");
}

function discardDraft(
  setState: (state: "closed" | "confirming") => void,
  open: (drawer: Drawer | null) => void,
): void {
  setState("closed");
  open(null);
}

function syncDiscard(
  ref: React.RefObject<HTMLDialogElement | null>,
  state: "closed" | "confirming",
): void {
  syncDialog(ref, state === "confirming");
}

function DiscardDialog(props: {
  readonly state: "closed" | "confirming";
  readonly setState: (state: "closed" | "confirming") => void;
  readonly open: (drawer: Drawer | null) => void;
}): React.ReactNode {
  const messages = useMessages(VAULT_MESSAGES);
  const ref = React.useRef<HTMLDialogElement>(null);
  const title = React.useId();
  React.useEffect(syncDiscard.bind(null, ref, props.state), [props.state]);
  return (
    <dialog
      ref={ref}
      className="vault-discard"
      aria-labelledby={title}
      onCancel={cancelDialog.bind(null, keepDraft.bind(null, props.setState))}
    >
      <h2 id={title}>{messages.discardTitle}</h2>
      <p>{messages.discardDetail}</p>
      <div className="vault-actions">
        <Button
          variant="secondary"
          onClick={keepDraft.bind(null, props.setState)}
        >
          {messages.keepEditing}
        </Button>
        <Button
          variant="danger"
          onClick={discardDraft.bind(null, props.setState, props.open)}
        >
          {messages.discardChanges}
        </Button>
      </div>
    </dialog>
  );
}
