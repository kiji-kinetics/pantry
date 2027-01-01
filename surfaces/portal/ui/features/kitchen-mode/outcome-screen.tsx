import type { OperationWords } from "@kiji-kinetics/control-api";
import { formatClockTime } from "@kiji-kinetics/ui/formatting";
import { Button } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import type { ShopProduct } from "@kiji-kinetics/ui/product-photos";
import { Check, Undo2 } from "lucide-react";
import React from "react";
import { undoOperationCard } from "../operation-decisions/requests";
import { Header } from "./header";
import { KITCHEN_MODE_MESSAGES } from "./kitchen-mode-messages";
import { ProductPhoto } from "./product-photo";
import { useSettled } from "./use-settled";
import { closeOf, type KitchenViewer } from "./viewer";

const OUTCOME_MS = 8_000;
const UNDO_MS = 20_000;

export type Outcome = Readonly<{
  end: "done" | "undone";
  title: OperationWords;
  product: ShopProduct | null;
  said: OperationWords | null;
  at: number;
  undo: string | null;
}>;

export function OutcomeScreen(
  props: Readonly<{
    organisationId: string;
    outcome: Outcome;
    viewer: KitchenViewer;
    more: boolean;
    status: string;
    next: () => void;
    undone: (outcome: Outcome) => void;
  }>,
): React.ReactNode {
  const { outcome, next, viewer } = props;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const language = useLanguage();
  const titleId = React.useId();
  const settled = useSettled();
  const [undoing, setUndoing] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const staysMs = outcome.undo === null ? OUTCOME_MS : UNDO_MS;
  React.useEffect(() => {
    if (undoing) return;
    const timer = window.setTimeout(next, staysMs);
    return () => window.clearTimeout(timer);
  }, [next, staysMs, undoing]);

  async function undo(cardId: string): Promise<void> {
    setUndoing(true);
    setProblem(null);
    try {
      const end = await undoOperationCard(props.organisationId, cardId);
      if (end.ok)
        props.undone({
          ...outcome,
          end: "undone",
          said: end.words,
          at: Date.now(),
          undo: null,
        });
      else setProblem(end.words?.[language] ?? text.notUndone);
    } catch {
      setProblem(text.notUndone);
    }
    setUndoing(false);
  }

  const { undo: cardId } = outcome;
  const time = formatClockTime(outcome.at);
  return (
    <>
      <Header status={props.status} close={closeOf(viewer)} />
      <section className="kitchen-mode-decision" aria-labelledby={titleId}>
        <ProductPhoto product={outcome.product} />
        <div className="kitchen-mode-words">
          {outcome.end === "done" ? (
            <p className="kitchen-mode-pill" data-tone="ok">
              <Check size={22} strokeWidth={2.4} aria-hidden="true" />
              {text.done}
            </p>
          ) : (
            <p className="kitchen-mode-pill" data-tone="plain">
              <Undo2 size={22} strokeWidth={2.4} aria-hidden="true" />
              {text.undone}
            </p>
          )}
          <div className="kitchen-mode-outcome" role="status">
            <h1 id={titleId}>
              {outcome.said?.[language] ?? outcome.title[language]}
            </h1>
            <p className="kitchen-mode-note">
              {viewer.kind === "shared_screen"
                ? outcome.end === "done"
                  ? text.approvedHere(time)
                  : text.undoneHere(time)
                : outcome.end === "done"
                  ? text.approvedBy(viewer.name, time)
                  : text.undoneBy(viewer.name, time)}
            </p>
          </div>
          {problem === null ? null : (
            <p className="kitchen-mode-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      </section>
      <div className="kitchen-mode-answers" aria-busy={undoing}>
        <Button variant="primary" disabled={undoing} onClick={next}>
          {props.more ? text.next : text.backToShop}
        </Button>
        {cardId === null ? null : (
          <Button
            disabled={undoing || !settled}
            onClick={() => void undo(cardId)}
          >
            {text.undo}
          </Button>
        )}
      </div>
    </>
  );
}
