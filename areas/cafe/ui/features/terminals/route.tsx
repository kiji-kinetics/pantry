import { Select } from "@kiji-kinetics/ui/select";
import { Plus } from "lucide-react";
import React from "react";
import { toast } from "sonner";
import {
  Button,
  ConfirmInPlace,
  EmptyState,
  CenterDialog,
  SideDrawer,
} from "@kiji-kinetics/ui/index";
import {
  PageSkeleton,
  RecoverableError,
  StatusChip,
} from "@kiji-kinetics/ui/page-components";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  activateTerminalPairing,
  assignSquarePosApp,
  configureSandboxTerminal,
  readTerminalOperations,
  readTerminalPairing,
  startTerminalPairing,
  retireTerminalCounter,
  type TerminalMutationTransport,
} from "./api";
import type {
  TerminalConfiguration,
  ReadyTerminalConfiguration,
  TerminalOperationsView,
} from "@kiji-kinetics/control-api/portal/terminals";
import { CounterSaleRoute } from "./counter-sale-route";
import type { CounterSaleOperationTransport } from "./counter-sale-api";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { counterCardBlock } from "@kiji-kinetics/control-api";
import { CAFE_MESSAGES } from "../cafe-messages";
import "./styles.css";
import type {
  TerminalCounterReadback,
  TerminalPairingReadback,
  TerminalPairingRequest,
} from "@kiji-kinetics/control-api";

const MESSAGES = defineMessages({
  en: {
    loadingCounters: "Loading counters",
    counters: "Counters",
    addACounter: "Add a counter",
    noCounters: "No counters",
    asOf: (time: string) => `As of ${time}`,
    unreadable: (count: number) =>
      `${count} assignment${count === 1 ? "" : "s"} could not be read. Those counters exist but Kiji Pantry cannot describe them.`,
    block: {
      checkout: "To add a counter, set up Kiji Checkout first.",
      policy: "To add a counter, publish a counter policy first.",
      square:
        "To add a counter, connect a Square account and refresh its locations.",
      testDevice: "To add a counter, Square Sandbox needs a test device.",
    },
    credentials: (target: string, health: string) =>
      `${target} · Credentials ${health}`,
    retired: "Retired",
    notReady: "Not ready",
    notLinked: "Not linked for payments",
    healthNotReported: "Health not reported",
    configurationOutOfDate: "Configuration out of date",
    stopTakingPayments: "Stop taking payments",
    stopQuestion: (counter: string) => `Stop card payments at ${counter}?`,
    /** A paired Terminal needs a new pairing to take payments again. */
    stopConsequence: (paired: boolean) =>
      `Payments that it took stay as they are.${paired ? " To use it again, pair the Terminal again." : ""}`,
    stopped: (counter: string) => `${counter} no longer takes card payments.`,
    notRetired: "The counter could not be retired.",
    target: {
      sandbox_simulated: "Square Sandbox test scenario",
      square_pos_app: "Square app on the counter iPad",
      paired_physical: "Square Terminal",
      lan_gateway_device: "Terminal on the shop gateway",
    } satisfies Record<
      TerminalCounterReadback["assignment"]["targetKind"],
      string
    >,
    credentialHealth: {
      active: "active",
      degraded: "degraded",
      reauth_required: "need reconnection",
      disabled: "disabled",
      revoked: "revoked",
      unavailable: "unavailable",
    } satisfies Record<TerminalCounterReadback["credentialHealth"], string>,
    countersUnavailable: "Counters are unavailable.",
    kinds: {
      terminal: { title: "Square Terminal", detail: "Pair it with a code." },
      ipad: { title: "Square app on an iPad", detail: "With a Square Reader." },
    },
    pairTitle: "Pair the Square Terminal",
    askingSquare: "Asking Square…",
    newCode: "Get a new code",
    codeExpired: "This code has expired.",
    pairSteps: (before: string | null) =>
      `On the Square Terminal, sign out, tap “Use a device code” and type this code${before === null ? "." : ` before ${before}.`}`,
    pairingCode: "Get a pairing code",
    addCounter: "Add counter",
    replace: "Replace",
    takesPaymentsWith: "Takes payments with",
    counter: "Counter",
    squareLocation: "Square location",
    terminalName: "Terminal name",
    testDevice: "Test device",
    replaces: (target: string, counter: string) =>
      `This replaces the ${target} at ${counter}.`,
    chooseCounter: "Choose a counter and a Square location.",
    chooseTestDevice: "Choose a Square Sandbox test device.",
    usesIpad: (counter: string) =>
      `${counter} now uses the Square app on the iPad.`,
    sandboxReplaced: "Sandbox terminal replaced.",
    sandboxActivated: "Sandbox terminal activated.",
    notChanged: "The counter was not changed.",
    noPairingCode: "Square gave no pairing code.",
    terminalReplaced: "Square Terminal replaced.",
    terminalPaired: "Square Terminal paired.",
    pairingUnchecked: "Pairing could not be checked.",
  },
  ja: {
    loadingCounters: "カウンターを読み込み中",
    counters: "カウンター",
    addACounter: "カウンターを追加",
    noCounters: "カウンターがありません",
    asOf: (time) => `${time}時点`,
    unreadable: (count) =>
      `${count}件の割り当てを読み込めませんでした。これらのカウンターはありますが、Kiji Pantry で内容を表示できません。`,
    block: {
      checkout:
        "カウンターを追加するには、先に Kiji Checkout を設定してください。",
      policy:
        "カウンターを追加するには、先にカウンターのポリシーを公開してください。",
      square:
        "カウンターを追加するには、Square アカウントを接続して店舗の一覧を更新してください。",
      testDevice:
        "カウンターを追加するには、Square Sandbox にテスト用のデバイスが必要です。",
    },
    credentials: (target, health) => `${target} · 認証情報: ${health}`,
    retired: "停止済み",
    notReady: "準備中",
    notLinked: "決済に未連携",
    healthNotReported: "状態の報告なし",
    configurationOutOfDate: "設定が古くなっています",
    stopTakingPayments: "決済の受け付けを停止",
    stopQuestion: (counter) => `${counter} のカード決済を停止しますか？`,
    stopConsequence: (paired) =>
      `これまでに受けた決済はそのまま残ります。${paired ? "もう一度使うには、決済端末をもう一度ペアリングしてください。" : ""}`,
    stopped: (counter) => `${counter} ではカード決済を受け付けなくなりました。`,
    notRetired: "カウンターを停止できませんでした。",
    target: {
      sandbox_simulated: "Square Sandbox のテストシナリオ",
      square_pos_app: "カウンターの iPad の Square アプリ",
      paired_physical: "Square Terminal",
      lan_gateway_device: "店舗ゲートウェイの決済端末",
    },
    credentialHealth: {
      active: "有効",
      degraded: "要確認",
      reauth_required: "再接続が必要",
      disabled: "無効",
      revoked: "取り消し済み",
      unavailable: "利用できません",
    },
    countersUnavailable: "カウンターを表示できません。",
    kinds: {
      terminal: {
        title: "Square Terminal",
        detail: "コードでペアリングします。",
      },
      ipad: {
        title: "iPad の Square アプリ",
        detail: "Square リーダーを使います。",
      },
    },
    pairTitle: "Square Terminal をペアリング",
    askingSquare: "Square に問い合わせ中…",
    newCode: "新しいコードを取得",
    codeExpired: "このコードは期限が切れました。",
    pairSteps: (before) =>
      `Square Terminal でサインアウトし、「Use a device code」をタップして、${before === null ? "" : `${before}までに`}このコードを入力してください。`,
    pairingCode: "ペアリングコードを取得",
    addCounter: "カウンターを追加",
    replace: "置き換える",
    takesPaymentsWith: "決済の受け付け方法",
    counter: "カウンター",
    squareLocation: "Square の店舗",
    terminalName: "決済端末の名前",
    testDevice: "テスト用のデバイス",
    replaces: (target, counter) => `${counter} の「${target}」を置き換えます。`,
    chooseCounter: "カウンターと Square の店舗を選んでください。",
    chooseTestDevice: "Square Sandbox のテスト用デバイスを選んでください。",
    usesIpad: (counter) =>
      `${counter} は iPad の Square アプリを使うようになりました。`,
    sandboxReplaced: "Sandbox の決済端末を置き換えました。",
    sandboxActivated: "Sandbox の決済端末を有効にしました。",
    notChanged: "カウンターは変更されませんでした。",
    noPairingCode: "Square からペアリングコードを取得できませんでした。",
    terminalReplaced: "Square Terminal を置き換えました。",
    terminalPaired: "Square Terminal をペアリングしました。",
    pairingUnchecked: "ペアリングを確認できませんでした。",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The messages for code outside a component: the toasts and form failures. */
function terminalMessages(): Messages {
  return MESSAGES[portalLanguage()];
}

type TerminalState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; view: TerminalOperationsView }>;

type TerminalOperationsPanelProps = Readonly<{
  organisationId: string;
  canManage: boolean;
  mutate: TerminalMutationTransport;
  /** A preview answers the operations of a counter itself. */
  operate?: CounterSaleOperationTransport;
}>;

/**
 * The counters this merchant takes card-present payments on.
 *
 * The panel states what Pantry knows and nothing more. A counter is shown as
 * blocked only for a recorded reason — a retired assignment — never because
 * a device has been quiet, and a counter whose location Commerce has not
 * linked for payments is labelled rather than hidden. An admin adds or
 * replaces a counter in one drawer.
 */
export function TerminalOperationsPanel(
  props: TerminalOperationsPanelProps,
): React.ReactNode {
  const [state, setState] = React.useState<TerminalState>({ kind: "loading" });
  const [readRevision, setReadRevision] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [activeCheckoutId] = React.useState<string | null>(
    readCounterSaleFromLocation,
  );

  React.useEffect(
    loadTerminalsEffect.bind(null, props.organisationId, setState),
    [props.organisationId, readRevision],
  );
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);

  if (state.kind === "loading") {
    return <PageSkeleton label={messages.loadingCounters} />;
  }
  if (state.kind === "failed") {
    return (
      <RecoverableError
        message={state.message}
        action={
          <Button
            variant="secondary"
            onClick={setReadRevision.bind(null, incrementTerminalReadRevision)}
          >
            {common.tryAgain}
          </Button>
        }
      />
    );
  }
  const { operations, configuration } = state.view;
  const block = props.canManage
    ? addCounterBlock(configuration, messages)
    : null;
  const addButton =
    props.canManage && block === null ? (
      <Button variant="primary" onClick={setAdding.bind(null, true)}>
        <Plus size={16} aria-hidden="true" />
        {messages.addACounter}
      </Button>
    ) : null;
  const empty =
    operations.counters.length === 0 && operations.unreadableAssignments === 0;

  return (
    <section className="terminal-page" aria-label={messages.counters}>
      {empty ? (
        <EmptyState
          title={messages.noCounters}
          description={block ?? undefined}
          actions={addButton}
        />
      ) : (
        <div className="terminal-toolbar">
          <p className="terminal-panel-timestamp">
            {messages.asOf(
              new Date(operations.generatedAt).toLocaleTimeString(
                portalLocale(),
                { hour: "numeric", minute: "2-digit" },
              ),
            )}
          </p>
          {block === null ? (
            addButton
          ) : (
            <p className="terminal-panel-warning">{block}</p>
          )}
        </div>
      )}
      {operations.unreadableAssignments > 0 ? (
        <p className="terminal-panel-warning">
          {messages.unreadable(operations.unreadableAssignments)}
        </p>
      ) : null}
      {operations.counters.length === 0 ? null : (
        <ul className="terminal-list">
          {operations.counters.map(
            renderTerminalCounter.bind(null, {
              messages,
              canManage: props.canManage,
              busy,
              retire: retireCounter.bind(null, props, state, setState, setBusy),
            }),
          )}
        </ul>
      )}
      {props.canManage && configuration.kind === "ready" ? (
        <AddCounter
          open={adding}
          close={setAdding.bind(null, false)}
          organisationId={props.organisationId}
          configuration={configuration}
          counters={operations.counters}
          mutate={props.mutate}
          operate={props.operate ?? requestOperation}
          setView={setTerminalView.bind(null, setState)}
        />
      ) : null}
      {activeCheckoutId === null ? null : (
        <CounterSaleRoute
          key={activeCheckoutId}
          organisationId={props.organisationId}
          checkoutId={activeCheckoutId}
          collection={{ kind: "enabled", mutate: props.mutate }}
          onUpdated={refreshTerminalView.bind(
            null,
            props.organisationId,
            setState,
          )}
        />
      )}
    </section>
  );
}

/** Why an admin cannot add a counter yet, or null when they can. */
function addCounterBlock(
  configuration: TerminalConfiguration,
  messages: Messages,
): string | null {
  if (configuration.kind === "blocked") return messages.block.checkout;
  if (configuration.pantryLocations.length === 0) return messages.block.policy;
  if (squareLocationOptions(configuration).length === 0)
    return messages.block.square;
  if (
    configuration.environment === "development" &&
    configuration.testDevices.length === 0
  )
    return messages.block.testDevice;
  return null;
}

function renderTerminalCounter(
  context: Readonly<{
    messages: Messages;
    canManage: boolean;
    busy: string | null;
    retire: (counter: TerminalCounterReadback) => Promise<void>;
  }>,
  counter: TerminalCounterReadback,
): React.ReactNode {
  const { messages } = context;
  return (
    <li key={counter.pantryLocationId} className="terminal-row">
      <div className="terminal-row-identity">
        <span className="terminal-row-location">
          {counter.pantryLocationId}
        </span>
        <span className="terminal-row-device">
          {messages.credentials(
            messages.target[counter.assignment.targetKind],
            messages.credentialHealth[counter.credentialHealth],
          )}
        </span>
      </div>
      <div className="terminal-row-state">
        <StatusChip
          status={{
            kind: counterCardBlock(counter) === null ? "success" : "neutral",
            label: statusLabel(counter, messages),
          }}
        />
        {counter.paymentsLinked ? null : (
          <span data-tone="caution">{messages.notLinked}</span>
        )}
        {counter.assignment.healthIsObservable ? null : (
          <span data-tone="quiet">{messages.healthNotReported}</span>
        )}
        {counter.assignment.capabilityCurrent ? null : (
          <span data-tone="caution">{messages.configurationOutOfDate}</span>
        )}
      </div>
      {context.canManage && counter.blockedReason !== "assignment_retired" ? (
        <ConfirmInPlace
          label={messages.stopTakingPayments}
          question={messages.stopQuestion(counter.pantryLocationId)}
          consequence={messages.stopConsequence(
            counter.assignment.targetKind === "paired_physical",
          )}
          confirmLabel={messages.stopTakingPayments}
          busy={context.busy === counter.pantryLocationId}
          onConfirm={context.retire.bind(null, counter)}
        />
      ) : null}
    </li>
  );
}

async function retireCounter(
  props: TerminalOperationsPanelProps,
  state: TerminalState,
  setState: React.Dispatch<React.SetStateAction<TerminalState>>,
  setBusy: React.Dispatch<React.SetStateAction<string | null>>,
  counter: TerminalCounterReadback,
): Promise<void> {
  setBusy(counter.pantryLocationId);
  try {
    const operations = await retireTerminalCounter(
      props.organisationId,
      counter,
      props.operate ?? requestOperation,
    );
    if (state.kind === "ready") {
      setState({
        kind: "ready",
        view: { operations, configuration: state.view.configuration },
      });
    }
    toast.success(terminalMessages().stopped(counter.pantryLocationId));
  } catch (cause) {
    toast.error(
      cause instanceof Error ? cause.message : terminalMessages().notRetired,
    );
  } finally {
    setBusy(null);
  }
}

function statusLabel(
  counter: TerminalCounterReadback,
  messages: Messages,
): string {
  // The lines beside the chip say why: the connection or the missing link.
  switch (counterCardBlock(counter)) {
    case null:
      return CAFE_MESSAGES[portalLanguage()].ready;
    case "assignment_retired":
      return messages.retired;
    case "square_not_connected":
    case "payments_not_linked":
      return messages.notReady;
  }
}

function loadTerminalsEffect(
  organisationId: string,
  setState: (state: TerminalState) => void,
): () => void {
  setState({ kind: "loading" });
  let cancelled = false;
  readTerminalOperations(organisationId).then(
    (view) => {
      if (!cancelled) setState({ kind: "ready", view });
    },
    (cause: unknown) => {
      if (cancelled) return;
      setState({
        kind: "failed",
        message:
          cause instanceof Error
            ? cause.message
            : terminalMessages().countersUnavailable,
      });
    },
  );
  return () => {
    cancelled = true;
  };
}

function incrementTerminalReadRevision(revision: number): number {
  return revision + 1;
}

function setTerminalView(
  setState: (state: TerminalState) => void,
  view: TerminalOperationsView,
): void {
  setState({ kind: "ready", view });
}

async function refreshTerminalView(
  organisationId: string,
  setState: (state: TerminalState) => void,
): Promise<void> {
  setTerminalView(setState, await readTerminalOperations(organisationId));
}

function readCounterSaleFromLocation(): string | null {
  const checkoutId = new URL(window.location.href).searchParams.get(
    "counterSale",
  );
  return checkoutId === null || checkoutId.length === 0 ? null : checkoutId;
}

/** What takes the payments of a new counter. */
type CounterKind = "terminal" | "ipad" | "sandbox";

/** The kinds that production offers; development uses the sandbox. */
const COUNTER_KINDS = ["terminal", "ipad"] as const;

type AddCounterProps = Readonly<{
  open: boolean;
  close: () => void;
  organisationId: string;
  configuration: ReadyTerminalConfiguration;
  counters: readonly TerminalCounterReadback[];
  mutate: TerminalMutationTransport;
  operate: CounterSaleOperationTransport;
  setView: (view: TerminalOperationsView) => void;
}>;

type PairingInProgress = Readonly<{
  pairing: TerminalPairingReadback;
  request: TerminalPairingRequest;
  replacing: boolean;
}>;

type AddCounterControls = Readonly<{
  setBusy: (busy: boolean) => void;
  setFailure: (failure: string | null) => void;
  setProgress: (progress: PairingInProgress | null) => void;
  /** Closes the panel, which starts again on a free counter next time. */
  close: () => void;
}>;

/**
 * The drawer that gives a counter its card payments, or replaces what it has.
 * Production pairs a Square Terminal or uses the Square app on an iPad;
 * development uses a Square Sandbox test device. While a pairing waits, a
 * modal with its code takes the place of the drawer. The pairing stays open
 * while the modal is closed: Pantry checks the code every five seconds, and
 * once Square names the device, the counter takes it.
 */
function AddCounter(props: AddCounterProps): React.ReactNode {
  const production = props.configuration.environment === "production";
  const [kind, setKind] = React.useState<CounterKind>(
    production ? "terminal" : "sandbox",
  );
  // Null until the admin chooses: then the drawer starts on the first counter
  // that takes no payments yet.
  const [counterId, setCounterId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<PairingInProgress | null>(
    null,
  );
  const close = closeAddCounter.bind(
    null,
    props.close,
    setFailure,
    setCounterId,
  );
  const controls: AddCounterControls = {
    setBusy,
    setFailure,
    setProgress,
    close,
  };
  React.useEffect(watchTerminalPairing.bind(null, props, controls, progress), [
    props.organisationId,
    progress,
  ]);
  const formId = React.useId();
  const chosenId = chooseCounter(props, counterId);
  const existing = activeCounter(props.counters, chosenId);
  const locations = squareLocationOptions(props.configuration);
  const messages = useMessages(MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);

  return (
    <>
      <SideDrawer
        open={props.open && progress === null}
        title={messages.addACounter}
        close={close}
        className="terminal-drawer"
        footer={
          <Button variant="primary" type="submit" form={formId} disabled={busy}>
            {busy
              ? kind === "terminal"
                ? messages.askingSquare
                : cafe.saving
              : kind === "terminal"
                ? messages.pairingCode
                : existing === null
                  ? messages.addCounter
                  : messages.replace}
          </Button>
        }
      >
        <form
          id={formId}
          className="side-drawer-body terminal-drawer-form"
          onSubmit={submitAddCounter.bind(
            null,
            props,
            controls,
            kind,
            existing !== null,
          )}
        >
          {production ? (
            <fieldset className="terminal-choices">
              <legend>{messages.takesPaymentsWith}</legend>
              {COUNTER_KINDS.map(
                renderCounterKind.bind(null, messages, kind, setKind, busy),
              )}
            </fieldset>
          ) : null}
          <label className="terminal-field">
            <span>{messages.counter}</span>
            <TerminalSelect
              name="pantryLocationId"
              items={props.configuration.pantryLocations.map(
                pantryLocationItem,
              )}
              value={chosenId}
              onValueChange={setCounterId}
              disabled={busy}
            />
          </label>
          {locations.length > 1 ? (
            <label className="terminal-field">
              <span>{messages.squareLocation}</span>
              <TerminalSelect
                name="squareLocation"
                items={locations}
                disabled={busy}
              />
            </label>
          ) : (
            <input
              type="hidden"
              name="squareLocation"
              value={locations[0]?.value ?? ""}
            />
          )}
          {kind === "terminal" ? (
            <label className="terminal-field">
              <span>{messages.terminalName}</span>
              <input
                key={chosenId}
                name="deviceName"
                defaultValue={chosenId}
                maxLength={128}
                disabled={busy}
                required
              />
            </label>
          ) : null}
          {kind === "sandbox" ? (
            <label className="terminal-field">
              <span>{messages.testDevice}</span>
              <TerminalSelect
                name="testDeviceId"
                items={props.configuration.testDevices.map(testDeviceItem)}
                disabled={busy}
              />
            </label>
          ) : null}
          {existing === null ? null : (
            <p className="terminal-drawer-note">
              {messages.replaces(
                messages.target[existing.assignment.targetKind],
                chosenId,
              )}
            </p>
          )}
          {failure === null ? null : (
            <p className="error-text" role="alert">
              {failure}
            </p>
          )}
        </form>
      </SideDrawer>
      <PairingDialog
        open={props.open}
        progress={progress}
        busy={busy}
        failure={failure}
        close={close}
        cancel={setProgress.bind(null, null)}
        renew={requestPairingCode.bind(null, props, controls)}
      />
    </>
  );
}

/** The code that a Square Terminal waits for: one short step, so a modal. */
function PairingDialog(
  props: Readonly<{
    open: boolean;
    progress: PairingInProgress | null;
    busy: boolean;
    failure: string | null;
    close: () => void;
    /** Stops the wait and goes back to the form. */
    cancel: () => void;
    renew: (request: TerminalPairingRequest, replacing: boolean) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const { progress } = props;
  const expired = progress?.pairing.status === "expired";
  return (
    <CenterDialog
      open={props.open && progress !== null}
      title={messages.pairTitle}
      close={props.close}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={props.busy}
            onClick={props.cancel}
          >
            {common.cancel}
          </Button>
          {progress !== null && expired ? (
            <Button
              variant="primary"
              disabled={props.busy}
              onClick={props.renew.bind(
                null,
                progress.request,
                progress.replacing,
              )}
            >
              {props.busy ? messages.askingSquare : messages.newCode}
            </Button>
          ) : null}
        </>
      }
    >
      {progress === null ? null : (
        <div className="side-drawer-body">
          {expired ? (
            <p className="terminal-drawer-note">{messages.codeExpired}</p>
          ) : (
            <>
              <p className="terminal-drawer-note">
                {messages.pairSteps(
                  progress.pairing.pairBy === null
                    ? null
                    : new Date(progress.pairing.pairBy).toLocaleTimeString(
                        portalLocale(),
                      ),
                )}
              </p>
              <p className="terminal-pairing-code">{progress.pairing.code}</p>
            </>
          )}
          {props.failure === null ? null : (
            <p className="error-text" role="alert">
              {props.failure}
            </p>
          )}
        </div>
      )}
    </CenterDialog>
  );
}

function closeAddCounter(
  close: () => void,
  setFailure: (failure: string | null) => void,
  setCounterId: (counterId: string | null) => void,
): void {
  setFailure(null);
  setCounterId(null);
  close();
}

/** The chosen counter, or the first one that takes no payments yet. */
function chooseCounter(
  props: AddCounterProps,
  counterId: string | null,
): string {
  const ids = props.configuration.pantryLocations.map(
    (location) => location.pantryLocationId,
  );
  if (counterId !== null && ids.includes(counterId)) return counterId;
  return (
    ids.find((id) => activeCounter(props.counters, id) === null) ?? ids[0] ?? ""
  );
}

function activeCounter(
  counters: readonly TerminalCounterReadback[],
  pantryLocationId: string,
): TerminalCounterReadback | null {
  return (
    counters.find(
      (counter) =>
        counter.pantryLocationId === pantryLocationId &&
        counter.blockedReason === null,
    ) ?? null
  );
}

function renderCounterKind(
  messages: Messages,
  chosen: CounterKind,
  setKind: (kind: CounterKind) => void,
  busy: boolean,
  kind: (typeof COUNTER_KINDS)[number],
): React.ReactNode {
  return (
    <label key={kind} className="terminal-choice">
      <input
        type="radio"
        name="counterKind"
        value={kind}
        checked={chosen === kind}
        disabled={busy}
        onChange={setKind.bind(null, kind)}
      />
      <span>
        <span className="terminal-choice-title">
          {messages.kinds[kind].title}
        </span>
        <span className="terminal-choice-detail">
          {messages.kinds[kind].detail}
        </span>
      </span>
    </label>
  );
}

async function submitAddCounter(
  props: AddCounterProps,
  controls: AddCounterControls,
  kind: CounterKind,
  replacing: boolean,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const place = parseCounterPlace(form);
  if (place === null) {
    controls.setFailure(terminalMessages().chooseCounter);
    return;
  }
  if (kind === "terminal") {
    const name = form.get("deviceName");
    const deviceName = typeof name === "string" ? name.trim() : "";
    await requestPairingCode(
      props,
      controls,
      {
        ...place,
        deviceName: deviceName.length > 0 ? deviceName : place.pantryLocationId,
      },
      replacing,
    );
    return;
  }
  const testDeviceId = form.get("testDeviceId");
  if (kind === "sandbox" && typeof testDeviceId !== "string") {
    controls.setFailure(terminalMessages().chooseTestDevice);
    return;
  }
  controls.setBusy(true);
  controls.setFailure(null);
  try {
    const view =
      kind === "ipad"
        ? await assignSquarePosApp(props.organisationId, place, props.operate)
        : await configureSandboxTerminal(
            props.organisationId,
            { ...place, testDeviceId: String(testDeviceId) },
            props.operate,
          );
    props.setView(view);
    controls.close();
    const messages = terminalMessages();
    toast.success(
      kind === "ipad"
        ? messages.usesIpad(place.pantryLocationId)
        : replacing
          ? messages.sandboxReplaced
          : messages.sandboxActivated,
    );
  } catch (cause) {
    controls.setFailure(
      cause instanceof Error ? cause.message : terminalMessages().notChanged,
    );
  } finally {
    controls.setBusy(false);
  }
}

/** Asks Square for a code that pairs a physical Terminal (production). */
async function requestPairingCode(
  props: AddCounterProps,
  controls: AddCounterControls,
  request: TerminalPairingRequest,
  replacing: boolean,
): Promise<void> {
  controls.setBusy(true);
  controls.setFailure(null);
  try {
    const pairing = await startTerminalPairing(
      props.organisationId,
      request,
      props.mutate,
    );
    controls.setProgress({ pairing, request, replacing });
  } catch (cause) {
    controls.setFailure(
      cause instanceof Error ? cause.message : terminalMessages().noPairingCode,
    );
  } finally {
    controls.setBusy(false);
  }
}

function watchTerminalPairing(
  props: AddCounterProps,
  controls: AddCounterControls,
  progress: PairingInProgress | null,
): (() => void) | undefined {
  if (progress === null || progress.pairing.status !== "open") return undefined;
  let stopped = false;
  const timer = setTimeout(async () => {
    try {
      const pairing = await readTerminalPairing(
        props.organisationId,
        progress.pairing.deviceCodeId,
        progress.request.integrationAccountId,
      );
      if (stopped) return;
      if (pairing.status !== "paired") {
        controls.setProgress({ ...progress, pairing });
        return;
      }
      props.setView(
        await activateTerminalPairing(
          props.organisationId,
          pairing.deviceCodeId,
          {
            pantryLocationId: progress.request.pantryLocationId,
            integrationAccountId: progress.request.integrationAccountId,
          },
          props.operate,
        ),
      );
      controls.setProgress(null);
      controls.close();
      toast.success(
        progress.replacing
          ? terminalMessages().terminalReplaced
          : terminalMessages().terminalPaired,
      );
    } catch (cause) {
      if (stopped) return;
      // The check stops here; Cancel goes back to the form for a new code.
      controls.setFailure(
        cause instanceof Error
          ? cause.message
          : terminalMessages().pairingUnchecked,
      );
    }
  }, 5_000);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

type SquareLocationOption = Readonly<{
  value: string;
  label: string;
}>;

function squareLocationOptions(
  configuration: ReadyTerminalConfiguration,
): readonly SquareLocationOption[] {
  const options: SquareLocationOption[] = [];
  for (const account of configuration.squareAccounts) {
    for (const location of account.locations) {
      options.push({
        value: squareLocationValue(
          account.integrationAccountId,
          location.providerLocationId,
        ),
        label: `${account.displayName} · ${location.displayName} · ${location.country}/${location.currency}`,
      });
    }
  }
  return options;
}

function squareLocationValue(
  integrationAccountId: string,
  providerLocationId: string,
): string {
  return `${encodeURIComponent(integrationAccountId)}|${encodeURIComponent(providerLocationId)}`;
}

type TerminalSelectItem = Readonly<{ value: string; label: string }>;

/**
 * A form Select. Without `value` it starts on its first item, as a native
 * select does.
 */
function TerminalSelect(
  props: Readonly<{
    name: string;
    items: readonly TerminalSelectItem[];
    disabled: boolean;
    value?: string;
    onValueChange?: (value: string) => void;
  }>,
): React.ReactNode {
  return (
    <Select.Root
      name={props.name}
      items={props.items}
      {...(props.value === undefined
        ? { defaultValue: props.items[0]?.value ?? null }
        : {
            value: props.value,
            onValueChange: chooseTerminalItem.bind(null, props.onValueChange),
          })}
      disabled={props.disabled}
      required
    >
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Popup>{props.items.map(renderTerminalSelectItem)}</Select.Popup>
    </Select.Root>
  );
}

function chooseTerminalItem(
  choose: ((value: string) => void) | undefined,
  value: string | null,
): void {
  if (value !== null) choose?.(value);
}

function renderTerminalSelectItem(item: TerminalSelectItem): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

function pantryLocationItem(
  location: ReadyTerminalConfiguration["pantryLocations"][number],
): TerminalSelectItem {
  return {
    value: location.pantryLocationId,
    label: `${location.pantryLocationId} · ${location.currency}`,
  };
}

function testDeviceItem(
  device: ReadyTerminalConfiguration["testDevices"][number],
): TerminalSelectItem {
  return { value: device.testDeviceId, label: device.label };
}

/** The counter and the Square location that a new assignment binds. */
function parseCounterPlace(form: FormData): Readonly<{
  pantryLocationId: string;
  integrationAccountId: string;
  providerLocationId: string;
}> | null {
  const pantryLocationId = form.get("pantryLocationId");
  const squareLocation = form.get("squareLocation");
  if (
    typeof pantryLocationId !== "string" ||
    typeof squareLocation !== "string"
  )
    return null;
  const separator = squareLocation.indexOf("|");
  if (separator <= 0 || separator === squareLocation.length - 1) return null;
  try {
    const integrationAccountId = decodeURIComponent(
      squareLocation.slice(0, separator),
    );
    const providerLocationId = decodeURIComponent(
      squareLocation.slice(separator + 1),
    );
    return integrationAccountId.length > 0 &&
      providerLocationId.length > 0 &&
      pantryLocationId.length > 0
      ? { pantryLocationId, integrationAccountId, providerLocationId }
      : null;
  } catch {
    return null;
  }
}
