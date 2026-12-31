import {
  factTexts,
  HIGHEST_SPOKEN_LEVEL,
  type OperationWords,
  type PendingOperation,
  type PendingOperationFact,
} from "@kiji-kinetics/control-api";
import { GlanceStrip } from "@kiji-kinetics/ui/charts";
import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { formatClockTime, formatSince } from "@kiji-kinetics/ui/formatting";
import { Button, useNow } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { useWallScreen } from "@kiji-kinetics/ui/wall-screen";
import "@kiji-kinetics/ui/wall-screen.css";
import { Check } from "lucide-react";
import React from "react";
import {
  useOperationAnswer,
  type OperationAnswerEnd,
} from "../operation-decisions/use-operation-answer";
import { useWaitingOperations } from "../operation-decisions/use-waiting-operations";
import { arrivedDecisions, decisionQueue } from "./decision-queue";
import {
  KITCHEN_MODE_MESSAGES,
  type KitchenModeMessages,
} from "./kitchen-mode-messages";
import "./kitchen-mode.css";

const SETTLE_MS = 700;
const OUTCOME_MS = 8_000;

export type KitchenModeBlocks = Readonly<{
  tiles: React.ReactNode;
  counter: React.ReactNode;
}>;

type Outcome = Readonly<{
  title: OperationWords;
  said: OperationWords | null;
  at: number;
}>;

export function KitchenMode(
  props: Readonly<{
    organisationId: string;
    memberName: string;
    day: string;
    blocks: KitchenModeBlocks;
    elsewhere: number | null;
    close: () => void;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const dialog = React.useRef<HTMLDialogElement>(null);
  const screen = React.useRef<HTMLDivElement>(null);
  const device = useWallScreen();
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const { read, reload } = useWaitingOperations(organisationId, {
    whileHidden: true,
  });
  const [later, setLater] = React.useState<ReadonlySet<string>>(new Set());
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const [problem, setProblem] = React.useState<Readonly<{
    id: string;
    text: string;
  }> | null>(null);

  React.useEffect(() => {
    syncDialog(dialog, true);
    return () => syncDialog(dialog, false);
  }, []);

  const { start, chime } = device;
  React.useEffect(() => start(screen.current), [start]);

  const operations = read.kind === "ready" ? read.value : null;
  const seen = React.useRef<ReadonlySet<string> | null>(null);
  React.useEffect(() => {
    if (operations === null) return;
    if (
      seen.current !== null &&
      arrivedDecisions(seen.current, operations).length > 0
    )
      chime();
    seen.current = new Set(operations.map(({ id }) => id));
  }, [operations, chime]);

  const queue = decisionQueue(operations ?? [], later);
  const closeOutcome = React.useCallback(() => setOutcome(null), []);
  const answered = async (
    card: PendingOperation,
    end: OperationAnswerEnd,
  ): Promise<void> => {
    setProblem(
      end.failure === null ? null : { id: card.id, text: end.failure },
    );
    if (end.decision === "allow" && end.failure === null)
      setOutcome({ title: card.title, said: end.said, at: Date.now() });
    await reload();
  };
  const state =
    read.kind === "failed"
      ? text.notRead
      : read.kind === "ready" && read.oldSince !== null
        ? text.lastUpdate(formatSince(read.oldSince))
        : null;

  return (
    <dialog
      ref={dialog}
      className="wall-dialog"
      aria-label={text.name}
      onCancel={cancelDialog.bind(null, props.close)}
      onPointerDown={device.touched}
    >
      <div
        ref={screen}
        className="kitchen-mode"
        data-view={
          outcome !== null
            ? "outcome"
            : queue.current !== null
              ? "decision"
              : "quiet"
        }
      >
        {outcome !== null ? (
          <OutcomeScreen
            outcome={outcome}
            memberName={props.memberName}
            more={queue.current !== null}
            status={waitingWords(queue, text)}
            close={props.close}
            next={closeOutcome}
          />
        ) : queue.current !== null ? (
          <DecisionScreen
            key={`${queue.current.id}:${queue.current.digest}`}
            organisationId={organisationId}
            card={queue.current}
            status={waitingWords(queue, text)}
            problem={problem?.id === queue.current.id ? problem.text : null}
            close={props.close}
            answered={answered}
            later={(id) => {
              setProblem(null);
              setLater((before) => new Set(before).add(id));
            }}
          />
        ) : (
          <QuietScreen
            day={props.day}
            memberName={props.memberName}
            blocks={props.blocks}
            reading={read.kind === "loading"}
            later={queue.later}
            elsewhere={props.elsewhere}
            problem={problem?.text ?? state}
            close={props.close}
            showLater={() => setLater(new Set())}
          />
        )}
      </div>
    </dialog>
  );
}

function waitingWords(
  queue: ReturnType<typeof decisionQueue>,
  text: KitchenModeMessages,
): string {
  const parts = [
    ...(queue.waiting > 0 ? [text.waiting(queue.waiting)] : []),
    ...(queue.later > 0 ? [text.forLater(queue.later)] : []),
  ];
  return parts.join(" · ");
}

function Header(
  props: Readonly<{ status: string; close: () => void }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const now = useNow(15_000);
  return (
    <header className="kitchen-mode-header">
      <span className="kitchen-mode-status" role="status">
        {props.status}
      </span>
      <time className="kitchen-mode-clock">{formatClockTime(now)}</time>
      <Button onClick={props.close}>{text.exit}</Button>
    </header>
  );
}

function QuietScreen(
  props: Readonly<{
    day: string;
    memberName: string;
    blocks: KitchenModeBlocks;
    reading: boolean;
    later: number;
    elsewhere: number | null;
    problem: string | null;
    close: () => void;
    showLater: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  return (
    <>
      <Header
        status={`${props.day} ${text.signedIn(props.memberName)}`}
        close={props.close}
      />
      <div className="kitchen-mode-headline">
        <h1>
          {props.reading
            ? text.reading
            : props.later > 0
              ? text.waitForLater(props.later)
              : text.nothingNeedsYou}
        </h1>
        {props.later > 0 ? (
          <Button variant="primary" size="lg" onClick={props.showLater}>
            {text.show(props.later)}
          </Button>
        ) : null}
      </div>
      {props.problem === null ? null : (
        <p className="kitchen-mode-problem" role="alert">
          {props.problem}
        </p>
      )}
      {props.elsewhere === null || props.elsewhere === 0 ? null : (
        <p className="kitchen-mode-elsewhere">
          {text.elsewhere(props.elsewhere)}
        </p>
      )}
      <GlanceStrip label={text.shopNow} links={false}>
        {props.blocks.tiles}
      </GlanceStrip>
      <div className="kitchen-mode-counter">{props.blocks.counter}</div>
    </>
  );
}

function DecisionScreen(
  props: Readonly<{
    organisationId: string;
    card: PendingOperation;
    status: string;
    problem: string | null;
    close: () => void;
    answered: (
      card: PendingOperation,
      end: OperationAnswerEnd,
    ) => Promise<void>;
    later: (id: string) => void;
  }>,
): React.ReactNode {
  const { card } = props;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const language = useLanguage();
  const titleId = React.useId();
  const settled = useSettled(SETTLE_MS);
  const { busy, problem, answer } = useOperationAnswer(
    props.organisationId,
    card,
    (end) => props.answered(card, end),
  );
  const answers = card.level <= HIGHEST_SPOKEN_LEVEL;
  const failure = problem ?? props.problem;
  return (
    <>
      <Header status={props.status} close={props.close} />
      <section className="kitchen-mode-decision" aria-labelledby={titleId}>
        <p className="kitchen-mode-pill" data-tone="agent">
          {text.asks}
        </p>
        <h1 id={titleId}>{card.title[language]}</h1>
        <dl className="kitchen-mode-facts">
          {card.facts.map((fact) => (
            <FactLine key={fact.label.en} fact={fact} />
          ))}
        </dl>
        {answers ? null : <p className="kitchen-mode-note">{text.ownDevice}</p>}
        {failure === null ? null : (
          <p className="kitchen-mode-problem" role="alert">
            {failure}
          </p>
        )}
      </section>
      <div
        className="kitchen-mode-answers"
        role="group"
        aria-label={text.answers}
        aria-busy={busy}
      >
        {answers ? (
          <>
            <Button
              variant="primary"
              disabled={busy || !settled}
              onClick={() => void answer("allow", false)}
            >
              {text.change}
            </Button>
            <Button
              disabled={busy || !settled}
              onClick={() => void answer("refuse", false)}
            >
              {text.refuse}
            </Button>
          </>
        ) : null}
        <Button
          className="kitchen-mode-later"
          disabled={busy || !settled}
          onClick={() => props.later(card.id)}
        >
          {text.later}
        </Button>
      </div>
    </>
  );
}

function FactLine(
  props: Readonly<{ fact: PendingOperationFact }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const language = useLanguage();
  const { fact } = props;
  const { from, to } = factTexts(fact, language);
  return (
    <div>
      <dt>{fact.label[language]}</dt>
      {fact.written === true ? (
        <dd data-hidden="true">{text.onOwnScreen}</dd>
      ) : (
        <dd>
          {from === null ? null : <del>{from}</del>}
          {to}
        </dd>
      )}
    </div>
  );
}

function OutcomeScreen(
  props: Readonly<{
    outcome: Outcome;
    memberName: string;
    more: boolean;
    status: string;
    close: () => void;
    next: () => void;
  }>,
): React.ReactNode {
  const { outcome, next } = props;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const language = useLanguage();
  const titleId = React.useId();
  React.useEffect(() => {
    const timer = window.setTimeout(next, OUTCOME_MS);
    return () => window.clearTimeout(timer);
  }, [next]);
  return (
    <>
      <Header status={props.status} close={props.close} />
      <section className="kitchen-mode-decision" aria-labelledby={titleId}>
        <p className="kitchen-mode-pill" data-tone="ok">
          <Check size={22} strokeWidth={2.4} aria-hidden="true" />
          {text.done}
        </p>
        <div className="kitchen-mode-outcome" role="status">
          <h1 id={titleId}>
            {outcome.said?.[language] ?? outcome.title[language]}
          </h1>
          <p className="kitchen-mode-note">
            {text.approvedBy(props.memberName, formatClockTime(outcome.at))}
          </p>
        </div>
      </section>
      <div className="kitchen-mode-answers">
        <Button variant="primary" onClick={next}>
          {props.more ? text.next : text.backToShop}
        </Button>
      </div>
    </>
  );
}

function useSettled(afterMs: number): boolean {
  const [settled, setSettled] = React.useState(false);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), afterMs);
    return () => window.clearTimeout(timer);
  }, [afterMs]);
  return settled;
}
