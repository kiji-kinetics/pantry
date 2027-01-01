import { MAX_PASSKEYS, type Passkey } from "@kiji-kinetics/control-api";
import {
  passkeysSupported,
  readPasskeys,
  removePasskey,
} from "@kiji-kinetics/control/portal/passkeys";
import {
  addPasskey,
  type SignInProblem,
} from "@kiji-kinetics/control/portal/strong-sign-in";
import { formatMediumDate } from "@kiji-kinetics/ui/formatting";
import {
  Button,
  CenterDialog,
  ConfirmInPlace,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { SettingsFacts } from "@kiji-kinetics/ui/settings-card";
import React from "react";
import { SIGN_IN_MESSAGES } from "./messages";

export function PasskeysDialog(
  props: Readonly<{ open: boolean; close: () => void }>,
): React.ReactNode {
  const text = useMessages(SIGN_IN_MESSAGES);
  return (
    <CenterDialog open={props.open} title={text.passkeys} close={props.close}>
      <PasskeyList />
    </CenterDialog>
  );
}

function PasskeyList(): React.ReactNode {
  const text = useMessages(SIGN_IN_MESSAGES);
  const { read, reload } = useLatestRead(readPasskeys);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  async function change(act: () => Promise<string | null>): Promise<void> {
    setBusy(true);
    setProblem(null);
    setProblem(await act());
    await reload();
    setBusy(false);
  }

  async function remove({ credentialId }: Passkey): Promise<string | null> {
    try {
      await removePasskey(credentialId);
      return null;
    } catch {
      return text.notRemoved;
    }
  }

  async function add(signedIn: boolean): Promise<string | null> {
    const stopped: SignInProblem | null = await addPasskey(signedIn);
    return stopped === null ? null : text.problems[stopped];
  }

  const list = read.kind === "ready" ? read.value : null;
  return (
    <div className="side-drawer-body" aria-busy={busy || list === null}>
      <p>{text.about}</p>
      {read.kind === "failed" ? (
        <p className="error-text" role="alert">
          {text.unreadable}
        </p>
      ) : null}
      {list === null ? null : list.passkeys.length === 0 ? (
        <p>{text.none}</p>
      ) : (
        <SettingsFacts
          label={text.passkeys}
          rows={list.passkeys.map((passkey) => ({
            id: passkey.credentialId,
            label: passkey.name,
            value: text.added(formatMediumDate(passkey.createdAt)),
            note:
              passkey.lastUsedAt === null
                ? null
                : text.used(formatMediumDate(passkey.lastUsedAt)),
            action: (
              <ConfirmInPlace
                label={text.remove}
                labelVariant="secondary"
                question={text.removeQuestion(passkey.name)}
                consequence={text.removeResult}
                confirmLabel={text.remove}
                busy={busy}
                onConfirm={() => change(() => remove(passkey))}
              />
            ),
          }))}
        />
      )}
      {problem === null ? null : (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      {list === null || list.passkeys.length >= MAX_PASSKEYS ? null : (
        <AddPasskey
          busy={busy}
          signedIn={list.setUp !== null}
          add={(signedIn) => void change(() => add(signedIn))}
        />
      )}
    </div>
  );
}

function AddPasskey(
  props: Readonly<{
    busy: boolean;
    signedIn: boolean;
    add: (signedIn: boolean) => void;
  }>,
): React.ReactNode {
  const text = useMessages(SIGN_IN_MESSAGES);
  if (!passkeysSupported()) return <p>{text.unsupported}</p>;
  return (
    <>
      {props.signedIn ? null : <p>{text.googleFirst}</p>}
      <Button
        variant="primary"
        disabled={props.busy}
        onClick={() => props.add(props.signedIn)}
      >
        {text.add}
      </Button>
    </>
  );
}
