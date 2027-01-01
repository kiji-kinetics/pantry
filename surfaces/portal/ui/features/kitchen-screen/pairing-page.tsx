import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { KITCHEN_SCREEN_MESSAGES } from "./messages";
import { usePairing } from "./use-pairing";

export function PairingPage(
  props: Readonly<{ signedIn: string | null; paired: () => void }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_SCREEN_MESSAGES);
  const pairing = usePairing(props.paired);
  return (
    <main className="kitchen-screen" aria-busy={pairing.kind === "opening"}>
      <h1>{text.title}</h1>
      {pairing.kind === "shows_code" ? (
        <>
          <p>{text.enterCode}</p>
          <p
            className="kitchen-screen-code"
            role="status"
            aria-label={text.code(pairing.pairing.code.split("").join(" "))}
          >
            {pairing.pairing.code}
          </p>
          <p className="kitchen-screen-note">{text.lasts}</p>
        </>
      ) : (
        <p role="status">
          {pairing.kind === "opening"
            ? text.gettingCode
            : pairing.kind === "limit"
              ? text.limit
              : text.noAnswer}
        </p>
      )}
      {props.signedIn === null ? null : (
        <p className="kitchen-screen-note">{text.signsOut(props.signedIn)}</p>
      )}
      <a href="/portal">{text.ownAccount}</a>
    </main>
  );
}
