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
import { Button } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  namesProduct,
  usePagePhotos,
  type ProductPhotoIndex,
  type ShopProduct,
} from "@kiji-kinetics/ui/product-photos";
import { useWallScreen } from "@kiji-kinetics/ui/wall-screen";
import "@kiji-kinetics/ui/wall-screen.css";
import { Check } from "lucide-react";
import React from "react";
import { createPortal } from "react-dom";
import {
  VoiceApprovalContext,
  VoiceApprovalLine,
} from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import {
  useOperationAnswer,
  type OperationAnswerEnd,
} from "../operation-decisions/use-operation-answer";
import { useWaitingOperations } from "../operation-decisions/use-waiting-operations";
import { arrivedDecisions, decisionQueue } from "./decision-queue";
import { Header } from "./header";
import {
  KITCHEN_MODE_MESSAGES,
  type KitchenModeMessages,
} from "./kitchen-mode-messages";
import { ProductPhoto } from "./product-photo";
import { SpokenScreen } from "./spoken-screen";
import { useKitchenVoice } from "./use-kitchen-voice";
import { VoiceBar } from "./voice-bar";
import "./kitchen-mode.css";

const VoicePageDialog = React.lazy(
  () => import("@kiji-kinetics/surface-voice/ui/features/voice/page-dialog"),
);

const SETTLE_MS = 700;
const OUTCOME_MS = 8_000;

export type KitchenModeBlocks = Readonly<{
  tiles: React.ReactNode;
  counter: React.ReactNode;
  bakeFacts: (inventoryItemId: string) => React.ReactNode;
}>;

type Outcome = Readonly<{
  title: OperationWords;
  product: ShopProduct | null;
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

  const photos = usePagePhotos();
  const voice = useKitchenVoice(organisationId);
  const [voiceDialog, setVoiceDialog] = React.useState<
    "unused" | "open" | "closed"
  >("unused");
  const [phrase, setPhrase] = React.useState<HTMLSpanElement | null>(null);
  const [cards] = React.useState(() => `conv_${crypto.randomUUID()}`);
  const cardScope = React.useMemo(
    () => ({ session: voice.session, conversationId: cards }),
    [voice.session, cards],
  );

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

  const asked = voice.asked?.id ?? null;
  const [before, setBefore] = React.useState<
    Readonly<{ turn: number | null; ids: ReadonlySet<string> }>
  >({ turn: null, ids: new Set() });
  if (before.turn !== asked)
    setBefore({
      turn: asked,
      ids: new Set((operations ?? []).map(({ id }) => id)),
    });
  const queue = decisionQueue(operations ?? [], later);
  const current =
    asked === null
      ? queue.current
      : decisionQueue(
          (operations ?? []).filter(({ id }) => !before.ids.has(id)),
          later,
        ).current;
  const view =
    outcome !== null
      ? "outcome"
      : current !== null
        ? "decision"
        : voice.asked !== null
          ? "spoken"
          : "quiet";
  const closeOutcome = React.useCallback(() => setOutcome(null), []);
  const answered = async (
    card: PendingOperation,
    end: OperationAnswerEnd,
  ): Promise<void> => {
    setProblem(
      end.failure === null ? null : { id: card.id, text: end.failure },
    );
    if (end.decision === "allow" && end.failure === null)
      setOutcome({
        title: card.title,
        product: productOf(card, photos),
        said: end.said,
        at: Date.now(),
      });
    await reload();
  };
  const state =
    read.kind === "failed"
      ? text.notRead
      : read.kind === "ready" && read.oldSince !== null
        ? text.lastUpdate(formatSince(read.oldSince))
        : null;

  return (
    <VoiceApprovalContext.Provider value={cardScope}>
      <dialog
        ref={dialog}
        className="wall-dialog"
        aria-label={text.name}
        onCancel={cancelDialog.bind(null, props.close)}
        onPointerDown={device.touched}
      >
        <div ref={screen} className="kitchen-mode" data-view={view}>
          {outcome !== null ? (
            <OutcomeScreen
              outcome={outcome}
              memberName={props.memberName}
              more={current !== null}
              status={waitingWords(queue, text)}
              close={props.close}
              next={closeOutcome}
            />
          ) : current !== null ? (
            <DecisionScreen
              key={`${current.id}:${current.digest}`}
              organisationId={organisationId}
              card={current}
              photos={photos}
              bakeFacts={props.blocks.bakeFacts}
              phrase={phrase}
              status={waitingWords(queue, text)}
              problem={problem?.id === current.id ? problem.text : null}
              close={props.close}
              answered={answered}
              later={(id) => {
                setProblem(null);
                setLater((before) => new Set(before).add(id));
              }}
            />
          ) : voice.asked !== null ? (
            <SpokenScreen
              key={voice.asked.id}
              turn={voice.asked}
              busy={voice.working || voice.status.kind === "capturing"}
              close={props.close}
              done={voice.close}
            />
          ) : (
            <QuietScreen
              day={props.day}
              blocks={props.blocks}
              reading={read.kind === "loading"}
              later={queue.later}
              elsewhere={props.elsewhere}
              problem={problem?.text ?? state}
              close={props.close}
              showLater={() => setLater(new Set())}
            />
          )}
          {view === "outcome" || (view === "decision" && !voice.on) ? null : (
            <VoiceBar
              voice={voice}
              openDialog={() => setVoiceDialog("open")}
              phrase={setPhrase}
            >
              {view === "spoken" ? (
                <Button
                  className="kitchen-mode-done"
                  onClick={voice.working ? voice.stop : voice.close}
                >
                  {voice.working ? text.stop : text.done}
                </Button>
              ) : view === "quiet" ? (
                <span className="kitchen-mode-member">
                  {text.signedIn(props.memberName)}
                </span>
              ) : null}
            </VoiceBar>
          )}
        </div>
      </dialog>
      {voiceDialog === "unused" ? null : (
        <React.Suspense fallback={null}>
          <VoicePageDialog
            organisationId={organisationId}
            open={voiceDialog === "open"}
            close={() => setVoiceDialog("closed")}
          />
        </React.Suspense>
      )}
    </VoiceApprovalContext.Provider>
  );
}

function productOf(
  { subject }: PendingOperation,
  photos: ProductPhotoIndex,
): ShopProduct | null {
  return subject === undefined
    ? null
    : (photos.byRecord.get(subject.id) ?? null);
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

function QuietScreen(
  props: Readonly<{
    day: string;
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
      <Header status={props.day} close={props.close} />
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
    photos: ProductPhotoIndex;
    bakeFacts: KitchenModeBlocks["bakeFacts"];
    phrase: HTMLElement | null;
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
  const { card, photos } = props;
  const product = productOf(card, photos);
  const stockItem = product?.inventoryItemId ?? card.subject?.id ?? null;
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
        <ProductPhoto product={product} />
        <div className="kitchen-mode-words">
          <p className="kitchen-mode-pill" data-tone="agent">
            {text.asks}
          </p>
          <h1 id={titleId}>{card.title[language]}</h1>
          <dl className="kitchen-mode-facts">
            {card.facts.map((fact) => (
              <FactLine key={fact.label.en} fact={fact} photos={photos} />
            ))}
            {stockItem === null ? null : props.bakeFacts(stockItem)}
          </dl>
          {answers ? null : (
            <p className="kitchen-mode-note">{text.ownDevice}</p>
          )}
          {failure === null ? null : (
            <p className="kitchen-mode-problem" role="alert">
              {failure}
            </p>
          )}
        </div>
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
      {answers && settled && props.phrase !== null
        ? createPortal(
            <VoiceApprovalLine
              target={{ kind: "operation", id: `${card.id}.${card.digest}` }}
              approve={() => answer("allow", true)}
            />,
            props.phrase,
          )
        : null}
    </>
  );
}

function mayShow(
  { written, before, after }: PendingOperationFact,
  photos: ProductPhotoIndex,
): boolean {
  return (
    written !== true ||
    [before, after].every(
      (value) =>
        value === null ||
        (typeof value === "string" && namesProduct(photos, value)),
    )
  );
}

function FactLine(
  props: Readonly<{ fact: PendingOperationFact; photos: ProductPhotoIndex }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const language = useLanguage();
  const { fact } = props;
  const { from, to } = factTexts(fact, language);
  return (
    <div>
      <dt>{fact.label[language]}</dt>
      {mayShow(fact, props.photos) ? (
        <dd>
          {from === null ? null : <del>{from}</del>}
          {to}
        </dd>
      ) : (
        <dd data-hidden="true">{text.onOwnScreen}</dd>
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
        <ProductPhoto product={outcome.product} />
        <div className="kitchen-mode-words">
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
