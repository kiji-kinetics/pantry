import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { assertNever } from "@kiji-kinetics/std";

import type {
  DropboxResourcePage,
  FileResourceAccount,
  FileResourceSelection,
  GoogleDrivePickedFile,
} from "@kiji-kinetics/control-api/portal/access-models";
import type { FileResourceDiscoveryEntry } from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  ACCESS_MESSAGES,
  accessMessages,
  type AccessMessages,
} from "./access-messages";
import { hideDialog, showDialog } from "@kiji-kinetics/ui/dialog";

type Words = AccessMessages["files"];
export type FileResourcePickerTransport = Readonly<{
  discoverDropbox: (
    input: Readonly<{
      integrationAccountId: string;
      path: string;
      query: string;
      cursor: string | null;
    }>,
  ) => Promise<DropboxResourcePage>;
  pickGoogleDrive: (
    integrationAccountId: string,
  ) => Promise<GoogleDrivePickedFile | null>;
}>;

type DiscoveryState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "loading"; previous: DropboxResourcePage | null }>
  | Readonly<{ kind: "ready"; page: DropboxResourcePage }>
  | Readonly<{
      kind: "failed";
      message: string;
      previous: DropboxResourcePage | null;
    }>;

export function FileResourcePicker(
  props: Readonly<{
    accounts: readonly FileResourceAccount[];
    selection: FileResourceSelection | null;
    change: (selection: FileResourceSelection | null) => void;
    transport: FileResourcePickerTransport;
  }>,
): React.ReactNode {
  const words = useMessages(ACCESS_MESSAGES).files;
  const [accountId, setAccountId] = React.useState(
    firstAccountId(props.accounts),
  );
  const account = findAccount(props.accounts, accountId);
  if (props.accounts.length === 0) {
    return (
      <p className="access35-inline-alert" role="status">
        {words.connectFirst}
      </p>
    );
  }
  return (
    <div className="access35-file-picker">
      <label htmlFor="access35-file-account">{words.account}</label>
      <Select.Root
        items={props.accounts.map(accountItem)}
        value={accountId}
        onValueChange={changeAccount.bind(null, setAccountId, props.change)}
      >
        <Select.Trigger id="access35-file-account">
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>{props.accounts.map(renderAccountOption)}</Select.Popup>
      </Select.Root>
      {account?.provider === "dropbox" ? (
        <DropboxResourcePicker
          key={account.integrationAccountId}
          account={account}
          change={props.change}
          transport={props.transport}
        />
      ) : account?.provider === "google_drive" ? (
        <GoogleDriveResourcePicker
          key={account.integrationAccountId}
          account={account}
          change={props.change}
          transport={props.transport}
        />
      ) : null}
      <p className="access35-picker-status" role="status">
        {selectionLabel(words, props.selection)}
      </p>
    </div>
  );
}

type DropboxPickerProps = Readonly<{
  account: FileResourceAccount;
  change: (selection: FileResourceSelection | null) => void;
  transport: FileResourcePickerTransport;
}>;

type DropboxPickerState = Readonly<{
  path: string;
  query: string;
  discovery: DiscoveryState;
}>;

class DropboxResourcePicker extends React.Component<
  DropboxPickerProps,
  DropboxPickerState
> {
  state: DropboxPickerState = {
    path: "",
    query: "",
    discovery: { kind: "idle" },
  };
  private disposed = false;
  private error = React.createRef<HTMLParagraphElement>();

  componentDidMount(): void {
    this.disposed = false;
  }

  componentWillUnmount(): void {
    this.disposed = true;
  }

  private setPath(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({
      path: event.currentTarget.value,
      discovery: { kind: "idle" },
    });
  }

  private setQuery(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({
      query: event.currentTarget.value,
      discovery: { kind: "idle" },
    });
  }

  private focusError = (): void => {
    this.error.current?.focus();
  };

  private searchKey(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (this.state.discovery.kind !== "loading") void this.search(null);
  }

  private async search(previous: DropboxResourcePage | null): Promise<void> {
    this.setState({ discovery: { kind: "loading", previous } });
    try {
      const page = await this.props.transport.discoverDropbox({
        integrationAccountId: this.props.account.integrationAccountId,
        path: this.state.path,
        query: this.state.query,
        cursor: previous?.nextCursor ?? null,
      });
      if (this.disposed) return;
      this.setState({
        discovery: {
          kind: "ready",
          page: {
            provider: "dropbox",
            entries: [...(previous?.entries ?? []), ...page.entries],
            nextCursor: page.nextCursor,
          },
        },
      });
    } catch (error) {
      if (!this.disposed)
        this.setState(
          {
            discovery: {
              kind: "failed",
              message: pickerProblem(error),
              previous,
            },
          },
          this.focusError,
        );
    }
  }

  render(): React.ReactNode {
    // The dialog around it re-renders on a change of language.
    const words = accessMessages().files;
    const discovery = this.state.discovery;
    const page = visibleDiscoveryPage(discovery);
    const busy = discovery.kind === "loading";
    return (
      <div className="access35-picker-controls" aria-busy={busy}>
        <label htmlFor="access35-dropbox-path">{words.dropboxPath}</label>
        <input
          id="access35-dropbox-path"
          value={this.state.path}
          disabled={busy}
          maxLength={2_048}
          placeholder={words.pathPlaceholder}
          onChange={this.setPath.bind(this)}
          onKeyDown={this.searchKey.bind(this)}
        />
        <label htmlFor="access35-dropbox-query">{words.find}</label>
        <input
          id="access35-dropbox-query"
          type="search"
          value={this.state.query}
          disabled={busy}
          maxLength={256}
          onChange={this.setQuery.bind(this)}
          onKeyDown={this.searchKey.bind(this)}
        />
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={this.search.bind(this, null)}
        >
          {busy ? words.searching : words.search}
        </button>
        {discovery.kind === "failed" ? (
          <p
            className="access35-inline-alert"
            role="alert"
            ref={this.error}
            tabIndex={-1}
          >
            {discovery.message}
          </p>
        ) : null}
        {page !== null ? (
          <>
            {page.entries.length === 0 ? (
              <p role="status">{words.noMatch}</p>
            ) : null}
            <ul className="access35-picker-results" aria-label={words.results}>
              {page.entries.map(
                renderDropboxChoice.bind(
                  null,
                  this.props.account,
                  this.props.change,
                ),
              )}
            </ul>
            {page.nextCursor === null ? null : (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={this.search.bind(this, page)}
              >
                {words.loadMore}
              </button>
            )}
          </>
        ) : null}
      </div>
    );
  }
}

function visibleDiscoveryPage(
  state: DiscoveryState,
): DropboxResourcePage | null {
  switch (state.kind) {
    case "idle":
      return null;
    case "ready":
      return state.page;
    case "loading":
    case "failed":
      return state.previous;
    default:
      return assertNever(state, "Unknown file discovery state");
  }
}

function GoogleDriveResourcePicker(
  props: Readonly<{
    account: FileResourceAccount;
    change: (selection: FileResourceSelection | null) => void;
    transport: FileResourcePickerTransport;
  }>,
): React.ReactNode {
  const words = useMessages(ACCESS_MESSAGES).files;
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const container = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const wasBusy = React.useRef(false);
  React.useEffect(restoreGooglePickerFocus.bind(null, trigger, wasBusy, busy), [
    busy,
  ]);
  return (
    <div className="access35-picker-controls" ref={container}>
      <p>{words.chooseInDrive}</p>
      <button
        type="button"
        ref={trigger}
        className="secondary"
        disabled={busy}
        onClick={startGoogleDrivePicker.bind(
          null,
          props.account,
          props.transport,
          props.change,
          setProblem,
          setBusy,
          container,
        )}
      >
        {busy ? words.openingDrive : words.chooseDriveFile}
      </button>
      {problem === null ? null : (
        <p className="access35-inline-alert" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

async function startGoogleDrivePicker(
  account: FileResourceAccount,
  transport: FileResourcePickerTransport,
  change: (selection: FileResourceSelection | null) => void,
  setProblem: React.Dispatch<React.SetStateAction<string | null>>,
  setBusy: React.Dispatch<React.SetStateAction<boolean>>,
  container: React.RefObject<HTMLDivElement | null>,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  // Google's picker cannot show over a modal: the dialog hides while it is
  // open and shows again after, with focus back on its opener.
  const dialog = event.currentTarget.closest("dialog");
  const trigger = dialog === null ? null : hideDialog(dialog);
  setBusy(true);
  setProblem(null);
  try {
    const file = await transport.pickGoogleDrive(account.integrationAccountId);
    if (file !== null && container.current?.isConnected === true) {
      change({
        integrationRef: integrationReference(account.integrationAccountId),
        scope: {
          kind: "gdrive_file",
          providerFileId: file.providerFileId,
          name: file.name,
        },
      });
    }
  } catch (error) {
    if (container.current?.isConnected === true)
      setProblem(pickerProblem(error));
  } finally {
    if (container.current?.isConnected === true) {
      setBusy(false);
      if (dialog?.isConnected === true && !dialog.open)
        showDialog(dialog, trigger);
    }
  }
}

function restoreGooglePickerFocus(
  trigger: React.RefObject<HTMLButtonElement | null>,
  previous: React.RefObject<boolean>,
  busy: boolean,
): void {
  if (previous.current && !busy) trigger.current?.focus();
  previous.current = busy;
}

function accountItem(
  account: FileResourceAccount,
): Readonly<{ value: string; label: string }> {
  return {
    value: account.integrationAccountId,
    label: `${account.displayName} · ${
      account.provider === "dropbox" ? "Dropbox" : "Google Drive"
    }`,
  };
}

function renderAccountOption(account: FileResourceAccount): React.ReactNode {
  return (
    <Select.Item
      key={account.integrationAccountId}
      value={account.integrationAccountId}
    >
      {account.displayName} ·{" "}
      {account.provider === "dropbox" ? "Dropbox" : "Google Drive"}
    </Select.Item>
  );
}

function renderDropboxChoice(
  account: FileResourceAccount,
  change: (selection: FileResourceSelection | null) => void,
  resource: FileResourceDiscoveryEntry,
): React.ReactNode {
  return (
    <li key={dropboxResourceId(resource)}>
      <button
        type="button"
        className="secondary"
        onClick={chooseDropboxResource.bind(null, change, account, resource)}
      >
        {resource.pathDisplay}
      </button>
    </li>
  );
}

function chooseDropboxResource(
  change: (selection: FileResourceSelection | null) => void,
  account: FileResourceAccount,
  resource: FileResourceDiscoveryEntry,
): void {
  const integrationRef = integrationReference(account.integrationAccountId);
  switch (resource.kind) {
    case "dropbox_folder":
      change({
        integrationRef,
        scope: {
          kind: resource.kind,
          providerFolderId: resource.providerFolderId,
          pathDisplay: resource.pathDisplay,
        },
      });
      return;
    case "dropbox_file":
      change({
        integrationRef,
        scope: {
          kind: resource.kind,
          providerFileId: resource.providerFileId,
          pathDisplay: resource.pathDisplay,
        },
      });
      return;
  }
}

function changeAccount(
  setAccountId: React.Dispatch<React.SetStateAction<string>>,
  change: (selection: FileResourceSelection | null) => void,
  value: string | null,
): void {
  if (value === null) return;
  setAccountId(value);
  change(null);
}

function firstAccountId(accounts: readonly FileResourceAccount[]): string {
  return accounts[0]?.integrationAccountId ?? "";
}

function findAccount(
  accounts: readonly FileResourceAccount[],
  integrationAccountId: string,
): FileResourceAccount | null {
  for (const account of accounts) {
    if (account.integrationAccountId === integrationAccountId) return account;
  }
  return null;
}

function dropboxResourceId(resource: FileResourceDiscoveryEntry): string {
  switch (resource.kind) {
    case "dropbox_folder":
      return resource.providerFolderId;
    case "dropbox_file":
      return resource.providerFileId;
  }
}

function selectionLabel(
  words: Words,
  selection: FileResourceSelection | null,
): string {
  if (selection === null) return words.noSelection;
  switch (selection.scope.kind) {
    case "dropbox_folder":
      return words.selectedFolder(selection.scope.pathDisplay);
    case "dropbox_file":
      return words.selectedFile(selection.scope.pathDisplay);
    case "gdrive_file":
      return words.selectedFile(selection.scope.name);
  }
}

function integrationReference(integrationAccountId: string): string {
  return `integration:${integrationAccountId}`;
}

function pickerProblem(error: unknown): string {
  // A network failure surfaces as a bare TypeError ("Failed to fetch"),
  // which is not operator copy; state the problem and the recovery instead.
  const words = accessMessages().files;
  if (error instanceof TypeError) {
    return words.unreachable;
  }
  return error instanceof Error && error.message.length > 0
    ? error.message
    : words.failed;
}
