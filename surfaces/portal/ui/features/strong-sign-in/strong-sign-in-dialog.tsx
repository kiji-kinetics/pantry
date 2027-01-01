import {
  acceptPasskeyOffer,
  closeSignIn,
  confirmWithGoogle,
  confirmWithPasskey,
  signInView,
  watchSignIn,
} from "@kiji-kinetics/control/portal/strong-sign-in";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useHeldWhileClosed } from "@kiji-kinetics/ui/dialog";
import { Button, CenterDialog } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { SIGN_IN_MESSAGES } from "./messages";

export function StrongSignInDialog(): React.ReactNode {
  const view = React.useSyncExternalStore(watchSignIn, signInView);
  const open = view.kind !== "closed";
  const shown = useHeldWhileClosed(view, open);
  const text = useMessages(SIGN_IN_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  if (shown.kind === "closed") return null;
  const offers = shown.kind === "offer";
  const google = (
    <Button
      variant={offers || shown.passkey ? "secondary" : "primary"}
      disabled={shown.busy}
      onClick={() => void confirmWithGoogle()}
    >
      {text.google}
    </Button>
  );
  return (
    <CenterDialog
      open={open}
      title={offers ? text.offerTitle : text.confirmTitle}
      close={closeSignIn}
      className="confirm-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={closeSignIn}>
            {offers ? text.notNow : common.cancel}
          </Button>
          {offers ? (
            <Button
              variant="primary"
              disabled={shown.busy}
              onClick={() => void acceptPasskeyOffer()}
            >
              {text.create}
            </Button>
          ) : (
            google
          )}
          {!offers && shown.passkey ? (
            <Button
              variant="primary"
              disabled={shown.busy}
              onClick={() => void confirmWithPasskey()}
            >
              {text.passkey}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="side-drawer-body">
        <p className="confirm-dialog-consequence">
          {offers
            ? text.offer
            : shown.passkey
              ? text.withPasskey
              : text.withGoogle}
        </p>
        {shown.problem === null ? null : (
          <p className="error-text" role="alert">
            {text.problems[shown.problem]}
          </p>
        )}
      </div>
    </CenterDialog>
  );
}
