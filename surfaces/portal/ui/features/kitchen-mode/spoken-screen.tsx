import type { VoiceTurn } from "@kiji-kinetics/surface-voice/ui/features/voice/session";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { Header } from "./header";
import { KITCHEN_MODE_MESSAGES } from "./kitchen-mode-messages";

const BACK_TO_SHOP_MS = 20_000;
const LONG_ANSWER = 150;

export function SpokenScreen(
  props: Readonly<{
    turn: VoiceTurn;
    busy: boolean;
    close: (() => void) | null;
    done: () => void;
  }>,
): React.ReactNode {
  const { turn, busy } = props;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const titleId = React.useId();
  const done = React.useRef(props.done);
  done.current = props.done;
  React.useEffect(() => {
    if (busy) return;
    let timer = 0;
    const wait = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => done.current(), BACK_TO_SHOP_MS);
    };
    wait();
    window.addEventListener("pointerdown", wait);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", wait);
    };
  }, [busy, turn.said]);
  return (
    <>
      <Header status={text.youSaid} close={props.close} />
      <p className="kitchen-mode-question">{text.quoted(turn.words)}</p>
      <section className="kitchen-mode-decision" aria-labelledby={titleId}>
        <div className="kitchen-mode-words">
          <p className="kitchen-mode-pill" data-tone="agent">
            {turn.said === "" ? text.works : text.answersYou}
          </p>
          <h1
            id={titleId}
            aria-live="polite"
            data-long={turn.said.length > LONG_ANSWER ? "" : undefined}
          >
            {turn.said === "" ? text.oneMoment : turn.said}
          </h1>
        </div>
      </section>
    </>
  );
}
