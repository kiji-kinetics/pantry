import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import type {
  FileResourceAccount,
  FileResourceSelection,
  GoogleDrivePickedFile,
} from "@kiji-kinetics/control-api/portal/access-models";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  ACCESS_MESSAGES,
  accessMessages,
  type AccessMessages,
} from "./access-messages";
import { hideDialog, showDialog } from "@kiji-kinetics/ui/dialog";

type Words = AccessMessages["files"];
export type FileResourcePickerTransport = Readonly<{
  pickGoogleDrive: (
    integrationAccountId: string,
  ) => Promise<GoogleDrivePickedFile | null>;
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
      {account === null ? null : (
        <GoogleDriveResourcePicker
          key={account.integrationAccountId}
          account={account}
          change={props.change}
          transport={props.transport}
        />
      )}
      <p className="access35-picker-status" role="status">
        {selectionLabel(words, props.selection)}
      </p>
    </div>
  );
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
    label: `${account.displayName} · Google Drive`,
  };
}

function renderAccountOption(account: FileResourceAccount): React.ReactNode {
  return (
    <Select.Item
      key={account.integrationAccountId}
      value={account.integrationAccountId}
    >
      {account.displayName} · Google Drive
    </Select.Item>
  );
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

function selectionLabel(
  words: Words,
  selection: FileResourceSelection | null,
): string {
  return selection === null
    ? words.noSelection
    : words.selectedFile(selection.scope.name);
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
