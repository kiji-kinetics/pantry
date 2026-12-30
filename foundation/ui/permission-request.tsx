import React from "react";
import { flushSync } from "react-dom";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Info,
  LoaderCircle,
  Minus,
  X,
} from "lucide-react";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "./common-messages";
import {
  cancelDialog,
  closeDialog,
  closeDialogNow,
  hideDialog,
  returnToSheet,
  shownSheet,
  showDialog,
  useDialogPresent,
  useHeldWhileClosed,
} from "./dialog";
import { useMessages } from "./language";
import { portalLanguage } from "./language-state";
import {
  holdLayoutMorph,
  prefersReducedMotion,
  type MorphEnd,
} from "./layout-morph";
import {
  dismissPromptToast,
  promptToastCard,
  promptToastControl,
  promptToastElement,
  revealPromptToast,
  showPromptToast,
  type PromptToastView,
} from "./prompt-toast";
import "./permission-request.css";
import { themeSpring } from "./theme-spring";
import type { Variant } from "@kiji-kinetics/type-utils";

const MESSAGES = defineMessages({
  en: {
    saving: "Saving your decision…",
    notSaved: "Your decision was not saved",
    openToRetry: "Open the request to try again.",
    allowed: "Request allowed",
    waiting: "Waiting for your decision",
    minimize: "Minimize",
    signedInAs: "Signed in as ",
    signedInAsAction: (name: string, action: string) =>
      `Signed in as ${name}. ${action}`,
    required: "Required",
    deny: "Deny",
    allow: "Allow",
  },
  ja: {
    saving: "判断を保存しています…",
    notSaved: "判断を保存できませんでした",
    openToRetry: "リクエストを開いて、もう一度お試しください。",
    allowed: "リクエストを許可しました",
    waiting: "判断を待っています",
    minimize: "最小化",
    signedInAs: "ログイン中: ",
    signedInAsAction: (name, action) => `ログイン中: ${name}。${action}`,
    required: "必須",
    deny: "拒否",
    allow: "許可",
  },
});

type PermissionRequestParty = {
  readonly name: string;
  readonly icon: React.ReactNode;
};

export type PermissionRequestItem = {
  readonly id: string;
  readonly label: string;
  readonly description: string | null;
  readonly required: boolean;
};

type PermissionRequestAction = {
  readonly label: string;
  readonly onSelect: () => void;
};

type PermissionRequestAccount = {
  readonly name: string;
  readonly action: PermissionRequestAction | null;
};

export type PermissionRequestDecision =
  | {
      readonly kind: "grant";
      readonly allowLabel?: string;
      readonly denyLabel?: string;
      readonly pending: "allow" | "deny" | null;
      readonly error: string | null;
      readonly onAllow: (selectedIds: readonly string[]) => Promise<boolean>;
      readonly onDeny: () => void;
    }
  | {
      readonly kind: "explain";
      readonly message: React.ReactNode;
      readonly pending: "primary" | "secondary" | null;
      readonly error: string | null;
      readonly primary: PermissionRequestAction | null;
      readonly secondary: PermissionRequestAction | null;
    }
  | {
      readonly kind: "result";
      readonly tone: "allowed" | "denied";
      readonly title: string;
      readonly message: React.ReactNode;
      readonly pending: "primary" | "secondary" | null;
      readonly error: string | null;
      readonly primary: PermissionRequestAction;
      readonly secondary: PermissionRequestAction | null;
    };

type ResultDecision = Variant<PermissionRequestDecision, "result">;

export type PermissionRequestCardProps = {
  readonly requester: PermissionRequestParty;
  readonly target: PermissionRequestParty;
  readonly title: string;
  readonly subtitle: React.ReactNode | null;
  readonly listHeading: string;
  readonly items: readonly PermissionRequestItem[];
  readonly selectedIds: readonly string[];
  readonly onSelectionChange: (ids: readonly string[]) => void;
  readonly decision: PermissionRequestDecision;
  readonly footnote: React.ReactNode | null;
  readonly signedInAs: PermissionRequestAccount | null;
};

type AuthorizationLayout = "compact" | "split";

type DialogLayout = AuthorizationLayout | "result";

export type PermissionRequestDialogProps = PermissionRequestCardProps & {
  readonly layout?: AuthorizationLayout;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onClosed?: () => void;
};

type ContentIds = {
  readonly title: string;
  readonly subtitle: string;
  readonly list: string;
  readonly error: string;
};

export function PermissionRequestCard(
  props: PermissionRequestCardProps,
): React.ReactNode {
  const ids = useContentIds();
  const decision = props.decision;
  return (
    <section
      className="permission-request"
      data-layout="stacked"
      aria-labelledby={ids.title}
      aria-describedby={
        decision.kind === "result" || props.subtitle !== null
          ? ids.subtitle
          : undefined
      }
    >
      {decision.kind === "result" ? (
        <ResultView ids={ids} heading="h3" decision={decision} />
      ) : (
        <PermissionRequestContent {...props} ids={ids} heading="h3" />
      )}
    </section>
  );
}

export function PermissionRequestDialog(
  props: PermissionRequestDialogProps,
): React.ReactNode {
  const { open, onClose, onClosed, layout, ...rest } = props;
  const ids = useContentIds();
  const minimizer = useMinimizablePrompt(
    rest.title,
    rest.decision,
    open,
    onClose,
  );
  React.useEffect(() => {
    if (!open && minimizer.minimized) onClosed?.();
  }, [open]);
  const card = { ...rest, decision: minimizer.decision };
  const chosen = layout ?? (card.items.length <= 3 ? "compact" : "split");
  const decision = card.decision;
  return (
    <AuthorizationDialog
      open={open && !minimizer.minimized}
      onClose={onClose}
      onClosed={onClosed}
      ids={ids}
      hasSubtitle={decision.kind === "result" || card.subtitle !== null}
      className={null}
      layout={decision.kind === "result" ? "result" : chosen}
      minimizer={minimizer}
    >
      {decision.kind === "result" ? (
        <ResultView ids={ids} heading="h2" decision={decision} />
      ) : (
        <PermissionRequestContent {...card} ids={ids} heading="h2" />
      )}
    </AuthorizationDialog>
  );
}

type Minimizer = Readonly<{
  minimized: boolean;
  minimize: () => void;
  dialog: React.RefObject<HTMLDialogElement | null>;
  card: React.RefObject<HTMLDivElement | null>;
  reopenTrigger: React.RefObject<HTMLElement | null>;
  decision: PermissionRequestDecision;
}>;

type AllowOutcome = "idle" | "working" | "succeeded" | "failed";

const TOAST_RADIUS = "14px";

function useMinimizablePrompt(
  title: string,
  decision: PermissionRequestDecision,
  open: boolean,
  onClose: () => void,
): Minimizer {
  const toastId = `permission-prompt${React.useId()}`;
  const [minimized, setMinimized] = React.useState(false);
  const [outcome, setOutcome] = React.useState<AllowOutcome>("idle");
  const controller = React.useRef<PromptMinimizer | null>(null);
  controller.current ??= new PromptMinimizer(toastId, setMinimized, setOutcome);
  const prompt = controller.current;
  prompt.title = title;
  prompt.decision = decision;
  prompt.onClose = onClose;
  const view = promptToastViewOf(title, decision, outcome);
  React.useEffect(() => {
    prompt.mounted = true;
    return () => prompt.unmount();
  }, [prompt]);
  React.useEffect(() => {
    if (minimized) prompt.showToast();
  }, [prompt, minimized, outcome, view.tone, view.title, view.message]);
  React.useEffect(() => {
    if (!open) prompt.closedByCaller();
  }, [prompt, open]);
  return {
    minimized,
    minimize: prompt.minimize,
    dialog: prompt.dialog,
    card: prompt.card,
    reopenTrigger: prompt.reopenTrigger,
    decision:
      decision.kind === "grant"
        ? { ...decision, onAllow: prompt.allow.bind(prompt, decision.onAllow) }
        : decision,
  };
}

class PromptMinimizer {
  readonly dialog: React.RefObject<HTMLDialogElement | null> = {
    current: null,
  };
  readonly card: React.RefObject<HTMLDivElement | null> = { current: null };
  readonly reopenTrigger: React.RefObject<HTMLElement | null> = {
    current: null,
  };
  title = "";
  decision: PermissionRequestDecision | null = null;
  onClose: () => void = noop;
  mounted = true;
  minimized = false;
  outcome: AllowOutcome = "idle";
  private moving = false;
  private hidden = false;
  private trigger: HTMLElement | null = null;

  constructor(
    readonly toastId: string,
    private readonly setMinimized: (minimized: boolean) => void,
    private readonly setOutcome: (outcome: AllowOutcome) => void,
  ) {}

  allow(
    onAllow: (selectedIds: readonly string[]) => Promise<boolean>,
    selectedIds: readonly string[],
  ): Promise<boolean> {
    const result = onAllow(selectedIds);
    this.outcome = "working";
    this.setOutcome("working");
    this.minimize();
    void result.then(this.settle.bind(this), this.settle.bind(this, false));
    return result;
  }

  readonly minimize = (): void => {
    void this.minimizeIntoToast();
  };

  readonly maximize = (): void => {
    if (!this.minimized || this.moving || !this.mounted) return;
    const dialog = this.dialog.current;
    if (dialog === null) return;
    const toastCard = promptToastElement(this.toastId);
    const morph =
      toastCard === null || prefersReducedMotion()
        ? null
        : holdLayoutMorph(toastEnd(toastCard), null);
    this.moving = true;
    dismissPromptToast(this.toastId);
    if (morph !== null) dialog.dataset.morphing = "";
    this.reopenTrigger.current = this.trigger;
    this.minimized = false;
    flushSync(() => this.setMinimized(false));
    const card = this.card.current;
    const settle = (): void => {
      delete dialog.dataset.morphing;
      this.moving = false;
    };
    if (morph === null || card === null || !dialog.open) {
      morph?.cancel();
      settle();
      return;
    }
    void morph
      .play({
        rect: card.getBoundingClientRect(),
        radius: getComputedStyle(card).borderRadius,
        content: card,
        context: "permission-request-dialog",
      })
      .then(settle);
  };

  showToast(): void {
    if (!this.minimized || this.decision === null) return;
    showPromptToast(
      this.toastId,
      promptToastViewOf(this.title, this.decision, this.outcome),
      {
        onOpen: this.mounted ? this.maximize : null,
        hidden: this.hidden,
        returnFocus: this.trigger,
        onSettledClose: this.mounted ? this.closeSettled : null,
      },
    );
  }

  closedByCaller(): void {
    if (!this.minimized) return;
    this.minimized = false;
    this.setMinimized(false);
    if (this.outcome === "working" || this.outcome === "succeeded") return;
    dismissPromptToast(this.toastId);
  }

  unmount(): void {
    this.mounted = false;
    if (!this.minimized) return;
    if (this.outcome === "working" || this.outcome === "succeeded")
      this.showToast();
    else dismissPromptToast(this.toastId);
  }

  private settle(ok: boolean): void {
    this.outcome = ok ? "succeeded" : "failed";
    if (this.mounted) this.setOutcome(this.outcome);
    else this.showToast();
  }

  private readonly closeSettled = (): void => {
    if (!this.mounted || !this.minimized) return;
    this.minimized = false;
    this.reopenTrigger.current = this.trigger;
    this.onClose();
    this.setMinimized(false);
  };

  private async minimizeIntoToast(): Promise<void> {
    const dialog = this.dialog.current;
    const card = this.card.current;
    if (this.minimized || this.moving || dialog === null || card === null)
      return;
    if (!dialog.open) return;
    this.moving = true;
    const reduced = prefersReducedMotion();
    const morph = reduced
      ? null
      : holdLayoutMorph(
          {
            rect: card.getBoundingClientRect(),
            radius: getComputedStyle(card).borderRadius,
            content: card,
            context: "permission-request-dialog",
          },
          "out",
        );
    if (reduced) await fadeOut(dialog);
    this.trigger = hideDialog(dialog) ?? this.trigger;
    this.minimized = true;
    this.hidden = morph !== null;
    this.setMinimized(true);
    this.showToast();
    const toastCard = await promptToastCard(this.toastId);
    if (toastCard === null) {
      morph?.cancel();
      this.hidden = false;
      this.moving = false;
      this.minimized = false;
      this.reopenTrigger.current = this.trigger;
      this.setMinimized(false);
      return;
    }
    promptToastControl(toastCard)?.focus({ preventScroll: true });
    if (morph !== null) await morph.play(toastEnd(toastCard));
    this.hidden = false;
    revealPromptToast(toastCard);
    this.moving = false;
    this.showToast();
  }
}

function toastEnd(card: HTMLElement): MorphEnd {
  return {
    rect: card.getBoundingClientRect(),
    radius: TOAST_RADIUS,
    content: card,
  };
}

async function fadeOut(dialog: HTMLDialogElement): Promise<void> {
  const fade = dialog.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 150,
    easing: "ease-out",
    fill: "forwards",
  });
  await Promise.race([
    fade.finished.catch(noop),
    new Promise((resolve) => window.setTimeout(resolve, 300)),
  ]);
  fade.cancel();
}

function promptToastViewOf(
  title: string,
  decision: PermissionRequestDecision,
  outcome: AllowOutcome,
): PromptToastView {
  const messages = MESSAGES[portalLanguage()];
  if (outcome === "working")
    return { tone: "loading", title: messages.saving, message: title };
  if (outcome === "failed")
    return {
      tone: "failure",
      title: messages.notSaved,
      message: decision.error ?? messages.openToRetry,
    };
  if (decision.kind === "result")
    return {
      tone: decision.tone === "allowed" ? "success" : "denied",
      title: decision.title,
      message: textOf(decision.message),
    };
  if (outcome === "succeeded")
    return {
      tone: "success",
      title: messages.allowed,
      message:
        decision.kind === "explain"
          ? (textOf(decision.message) ?? title)
          : title,
    };
  return {
    tone: "waiting",
    title: messages.waiting,
    message: title,
  };
}

function textOf(node: React.ReactNode): string | null {
  return typeof node === "string" && node.length > 0 ? node : null;
}

function noop(): void {}

export type AuthorizationScreenProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly className?: string;
  readonly requester: PermissionRequestParty;
  readonly target: PermissionRequestParty;
  readonly title: string;
  readonly subtitle: React.ReactNode | null;
  readonly asideHeading: string;
  readonly aside: React.ReactNode;
  readonly confirm: PermissionRequestAction;
  readonly cancelLabel: string;
  readonly footnote: React.ReactNode | null;
  readonly account?: PermissionRequestAccount | null;
  readonly layout?: AuthorizationLayout;
};

export function AuthorizationScreen(
  props: AuthorizationScreenProps,
): React.ReactNode {
  const ids = useContentIds();
  const layout = props.layout ?? "compact";
  return (
    <AuthorizationDialog
      open={props.open}
      onClose={props.onClose}
      ids={ids}
      hasSubtitle={props.subtitle !== null}
      className={props.className ?? null}
      layout={layout}
      standIn
    >
      <AuthorizationFrame
        ids={ids}
        heading="h2"
        requester={props.requester}
        target={props.target}
        title={props.title}
        subtitle={props.subtitle}
        aside={
          <AsideList id={ids.list} heading={props.asideHeading}>
            {props.aside}
          </AsideList>
        }
        decision={
          <>
            {props.footnote !== null && (
              <p className="permission-request-footnote">{props.footnote}</p>
            )}
            <div className="permission-request-actions">
              {layout === "split" ? (
                <ActionButton
                  tone="secondary"
                  label={props.cancelLabel}
                  busy={false}
                  blocked={false}
                  describedBy={undefined}
                  onSelect={props.onClose}
                />
              ) : null}
              <ActionButton
                tone="primary"
                label={props.confirm.label}
                busy={false}
                blocked={false}
                describedBy={undefined}
                onSelect={props.confirm.onSelect}
              />
            </div>
          </>
        }
        account={props.account ?? null}
      />
    </AuthorizationDialog>
  );
}

function AuthorizationDialog(
  props: Readonly<{
    open: boolean;
    onClose: () => void;
    onClosed?: () => void;
    ids: ContentIds;
    hasSubtitle: boolean;
    className: string | null;
    layout: DialogLayout;
    standIn?: boolean;
    minimizer?: Minimizer;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const ownDialog = React.useRef<HTMLDialogElement>(null);
  const ownCard = React.useRef<HTMLDivElement>(null);
  const dialog = props.minimizer?.dialog ?? ownDialog;
  const card = props.minimizer?.card ?? ownCard;
  const size = useLastSize(card);
  const standingFor = React.useRef<HTMLDialogElement | null>(null);
  const [present, setPresent] = useDialogPresent(props.open);
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  React.useLayoutEffect(
    syncAuthorizationDialog.bind(
      null,
      {
        dialog,
        card,
        size,
        standingFor,
        reopenTrigger: props.minimizer?.reopenTrigger ?? null,
      },
      props.open,
      props.standIn === true,
      setPresent,
      props.onClosed,
    ),
    [props.open],
  );
  const held = useHeldWhileClosed(
    { layout: props.layout, children: props.children },
    props.open,
  );
  const view = present
    ? held
    : { layout: props.layout, children: props.children };
  React.useLayoutEffect(resizeFrom.bind(null, card, size), [view.layout]);
  return (
    <dialog
      ref={dialog}
      className={
        props.className === null
          ? "permission-request-dialog"
          : `permission-request-dialog ${props.className}`
      }
      data-layout={view.layout}
      data-own-resize=""
      aria-labelledby={props.ids.title}
      aria-describedby={props.hasSubtitle ? props.ids.subtitle : undefined}
      onCancel={cancelDialog.bind(null, props.onClose)}
    >
      <div ref={card} className="permission-request" data-layout={view.layout}>
        {props.minimizer === undefined ? null : (
          <button
            type="button"
            className="permission-request-minimize"
            aria-label={messages.minimize}
            title={messages.minimize}
            onClick={props.minimizer.minimize}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="permission-request-close"
          aria-label={common.close}
          onClick={props.onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
        {view.children}
      </div>
    </dialog>
  );
}

type AuthorizationDialogParts = Readonly<{
  dialog: React.RefObject<HTMLDialogElement | null>;
  card: React.RefObject<HTMLDivElement | null>;
  size: React.RefObject<Size | null>;
  standingFor: React.RefObject<HTMLDialogElement | null>;
  reopenTrigger: React.RefObject<HTMLElement | null> | null;
}>;

function syncAuthorizationDialog(
  parts: AuthorizationDialogParts,
  open: boolean,
  standIn: boolean,
  setPresent: React.Dispatch<React.SetStateAction<boolean>>,
  onClosed: (() => void) | undefined,
): void {
  const dialog = parts.dialog.current;
  const card = parts.card.current;
  if (dialog === null || card === null) return;
  if (open) {
    const sheet = standIn && !dialog.open ? shownSheet() : null;
    const from = sheet?.getBoundingClientRect() ?? null;
    parts.standingFor.current = sheet;
    if (sheet !== null) dialog.dataset.standsIn = "";
    const trigger = parts.reopenTrigger?.current ?? null;
    if (parts.reopenTrigger !== null) parts.reopenTrigger.current = null;
    showDialog(dialog, trigger);
    if (from !== null && !reducedMotion()) growFromSheet(parts, from);
    return;
  }
  if (!dialog.open) {
    setPresent(false);
    return;
  }
  const sheet = parts.standingFor.current;
  parts.standingFor.current = null;
  const closed = (): void => {
    delete dialog.dataset.standsIn;
    setPresent(false);
    onClosed?.();
  };
  if (sheet === null || reducedMotion()) {
    closeDialog(dialog, closed);
    return;
  }
  const box = card.getBoundingClientRect();
  closeDialogNow(dialog, closed);
  returnToSheet(sheet, box);
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function growFromSheet(
  parts: AuthorizationDialogParts,
  from: DOMRectReadOnly,
): void {
  const card = parts.card.current;
  if (card === null) return;
  parts.size.current = { width: from.width, height: from.height };
  resizeFrom(parts.card, parts.size);
  const spring = themeSpring(card, "smooth");
  if (!(spring.duration > 0)) return;
  for (const child of card.children)
    child.animate([{ opacity: 0 }, { opacity: 1 }], {
      ...spring,
      fill: "backwards",
    });
}

type Size = Readonly<{ width: number; height: number }>;

function useLastSize(
  card: React.RefObject<HTMLDivElement | null>,
): React.RefObject<Size | null> {
  const size = React.useRef<Size | null>(null);
  React.useLayoutEffect(() => {
    const element = card.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.borderBoxSize[0];
      if (box !== undefined)
        size.current = { width: box.inlineSize, height: box.blockSize };
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [card]);
  return size;
}

function resizeFrom(
  card: React.RefObject<HTMLDivElement | null>,
  size: React.RefObject<Size | null>,
): (() => void) | undefined {
  const element = card.current;
  const from = size.current;
  if (element === null || from === null || from.width === 0) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = { width: element.offsetWidth, height: element.offsetHeight };
  if (to.width === from.width && to.height === from.height) return;
  element.style.setProperty(
    "--permission-request-final-width",
    `${to.width}px`,
  );
  element.style.width = `${from.width}px`;
  element.style.height = `${from.height}px`;
  void element.offsetWidth;
  element.dataset.resizing = "";
  element.style.width = `${to.width}px`;
  element.style.height = `${to.height}px`;
  const settle = (): void => {
    window.clearTimeout(fallback);
    element.removeEventListener("transitionend", onEnd);
    delete element.dataset.resizing;
    element.style.removeProperty("width");
    element.style.removeProperty("height");
    element.style.removeProperty("--permission-request-final-width");
  };
  const onEnd = (event: TransitionEvent): void => {
    if (event.target === element && event.propertyName === "height") settle();
  };
  const fallback = window.setTimeout(settle, 1000);
  element.addEventListener("transitionend", onEnd);
  return settle;
}

function useContentIds(): ContentIds {
  const base = React.useId();
  return {
    title: `${base}-title`,
    subtitle: `${base}-subtitle`,
    list: `${base}-list`,
    error: `${base}-error`,
  };
}

function AuthorizationFrame(
  props: Readonly<{
    ids: ContentIds;
    heading: "h2" | "h3";
    requester: PermissionRequestParty;
    target: PermissionRequestParty;
    title: string;
    subtitle: React.ReactNode | null;
    aside: React.ReactNode;
    decision: React.ReactNode;
    account: PermissionRequestAccount | null;
  }>,
): React.ReactNode {
  const Heading = props.heading;
  return (
    <>
      <div className="permission-request-head">
        <div className="permission-request-parties" aria-hidden="true">
          <span className="permission-request-avatar">
            {props.requester.icon}
          </span>
          <span className="permission-request-connector">
            <ArrowLeftRight size={18} />
          </span>
          <span className="permission-request-avatar">{props.target.icon}</span>
        </div>
        <Heading id={props.ids.title} className="permission-request-title">
          {props.title}
        </Heading>
        {props.account === null ? null : (
          <AccountChip account={props.account} />
        )}
        {props.subtitle !== null && (
          <p id={props.ids.subtitle} className="permission-request-subtitle">
            {props.subtitle}
          </p>
        )}
      </div>
      <div className="permission-request-aside">{props.aside}</div>
      <div className="permission-request-decision">{props.decision}</div>
    </>
  );
}

function AccountChip(
  props: Readonly<{ account: PermissionRequestAccount }>,
): React.ReactNode {
  const { account } = props;
  const messages = useMessages(MESSAGES);
  const content = (
    <>
      <span className="permission-request-chip-avatar" aria-hidden="true">
        {initialOf(account.name)}
      </span>
      <span className="permission-request-chip-name">{account.name}</span>
      {account.action === null ? null : (
        <ChevronDown size={14} aria-hidden="true" />
      )}
    </>
  );
  return account.action === null ? (
    <p className="permission-request-chip">
      <span className="visually-hidden">{messages.signedInAs}</span>
      {content}
    </p>
  ) : (
    <button
      type="button"
      className="permission-request-chip"
      aria-label={messages.signedInAsAction(account.name, account.action.label)}
      onClick={account.action.onSelect}
    >
      {content}
    </button>
  );
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function AsideList(
  props: Readonly<{
    id: string;
    heading: string;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <div
      className="permission-request-list"
      role="group"
      aria-labelledby={props.id}
    >
      <p id={props.id} className="visually-hidden">
        {props.heading}
      </p>
      {props.children}
    </div>
  );
}

function PermissionRequestContent(
  props: PermissionRequestCardProps & {
    readonly ids: ContentIds;
    readonly heading: "h2" | "h3";
  },
): React.ReactNode {
  const decision = props.decision;
  const pending = decision.pending !== null;
  const readOnly = decision.kind !== "grant" || pending;
  const selected = withRequired(props.items, props.selectedIds);
  return (
    <AuthorizationFrame
      ids={props.ids}
      heading={props.heading}
      requester={props.requester}
      target={props.target}
      title={props.title}
      subtitle={props.subtitle}
      aside={
        <AsideList id={props.ids.list} heading={props.listHeading}>
          <ul>
            {props.items.map(
              renderItem.bind(null, {
                items: props.items,
                mixed:
                  props.items.some(isRequired) &&
                  !props.items.every(isRequired),
                selected,
                readOnly,
                onSelectionChange: props.onSelectionChange,
              }),
            )}
          </ul>
        </AsideList>
      }
      decision={
        <>
          {decision.kind === "explain" && (
            <div className="permission-request-explain">
              <Info size={16} aria-hidden="true" />
              <div>{decision.message}</div>
            </div>
          )}
          {decision.error !== null && (
            <p
              id={props.ids.error}
              className="permission-request-error"
              role="alert"
            >
              {decision.error}
            </p>
          )}
          {props.footnote !== null && (
            <p className="permission-request-footnote">{props.footnote}</p>
          )}
          <DecisionActions
            decision={decision}
            selected={selected}
            errorId={decision.error === null ? undefined : props.ids.error}
          />
        </>
      }
      account={props.signedInAs}
    />
  );
}

function ResultView(
  props: Readonly<{
    ids: ContentIds;
    heading: "h2" | "h3";
    decision: ResultDecision;
  }>,
): React.ReactNode {
  const { decision, ids } = props;
  const Heading = props.heading;
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const element = root.current;
    if (element === null || element.contains(document.activeElement)) return;
    const dialog = element.closest("dialog");
    if (dialog === null || !dialog.open) return;
    element
      .querySelector<HTMLButtonElement>(
        '.permission-request-button[data-tone="primary"]',
      )
      ?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={root}
      className="permission-request-result"
      data-tone={decision.tone}
    >
      <span className="permission-request-result-mark" aria-hidden="true">
        {decision.tone === "allowed" ? (
          <Check size={30} strokeWidth={2.5} />
        ) : (
          <X size={30} strokeWidth={2.5} />
        )}
      </span>
      <Heading id={ids.title} className="permission-request-title">
        {decision.title}
      </Heading>
      <div id={ids.subtitle} className="permission-request-subtitle">
        {decision.message}
      </div>
      {decision.error !== null && (
        <p id={ids.error} className="permission-request-error" role="alert">
          {decision.error}
        </p>
      )}
      <DecisionActions
        decision={decision}
        selected={new Set()}
        errorId={decision.error === null ? undefined : ids.error}
      />
    </div>
  );
}

type ItemContext = {
  readonly items: readonly PermissionRequestItem[];
  readonly mixed: boolean;
  readonly selected: ReadonlySet<string>;
  readonly readOnly: boolean;
  readonly onSelectionChange: (ids: readonly string[]) => void;
};

function renderItem(
  context: ItemContext,
  item: PermissionRequestItem,
): React.ReactNode {
  return <PermissionRow key={item.id} context={context} item={item} />;
}

function PermissionRow(
  props: Readonly<{ context: ItemContext; item: PermissionRequestItem }>,
): React.ReactNode {
  const base = React.useId();
  const { context, item } = props;
  const messages = useMessages(MESSAGES);
  const labelId = `${base}-label`;
  const descriptionId = `${base}-description`;
  const copy = (
    <span className="permission-request-item-copy">
      <span id={labelId} className="permission-request-item-label">
        {item.label}
      </span>
      {item.description !== null && (
        <span
          id={descriptionId}
          className="permission-request-item-description"
        >
          {item.description}
        </span>
      )}
    </span>
  );
  if (item.required)
    return (
      <li>
        <div className="permission-request-item" data-required="true">
          <span className="permission-request-mark" aria-hidden="true">
            <Check size={14} strokeWidth={2.5} />
          </span>
          {copy}
          {context.mixed && (
            <span className="permission-request-pill">{messages.required}</span>
          )}
        </div>
      </li>
    );
  return (
    <li>
      <label
        className="permission-request-item"
        data-required={item.required}
        data-readonly={context.readOnly}
      >
        <span className="permission-request-check">
          <input
            type="checkbox"
            checked={context.selected.has(item.id)}
            disabled={context.readOnly}
            aria-labelledby={labelId}
            aria-describedby={
              item.description === null ? undefined : descriptionId
            }
            onChange={toggleItem.bind(null, context, item.id)}
          />
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </span>
        {copy}
      </label>
    </li>
  );
}

function DecisionActions(
  props: Readonly<{
    decision: PermissionRequestDecision;
    selected: ReadonlySet<string>;
    errorId: string | undefined;
  }>,
): React.ReactNode {
  const decision = props.decision;
  const messages = useMessages(MESSAGES);
  switch (decision.kind) {
    case "grant":
      return (
        <div className="permission-request-actions">
          <ActionButton
            tone="secondary"
            label={decision.denyLabel ?? messages.deny}
            busy={decision.pending === "deny"}
            blocked={decision.pending !== null}
            describedBy={props.errorId}
            onSelect={decision.onDeny}
          />
          <ActionButton
            tone="primary"
            label={decision.allowLabel ?? messages.allow}
            busy={decision.pending === "allow"}
            blocked={decision.pending !== null}
            describedBy={props.errorId}
            onSelect={allow.bind(null, decision.onAllow, props.selected)}
          />
        </div>
      );
    case "explain":
    case "result":
      if (decision.primary === null && decision.secondary === null) return null;
      return (
        <div className="permission-request-actions">
          {decision.secondary !== null && (
            <ActionButton
              tone="secondary"
              label={decision.secondary.label}
              busy={decision.pending === "secondary"}
              blocked={decision.pending !== null}
              describedBy={props.errorId}
              onSelect={decision.secondary.onSelect}
            />
          )}
          {decision.primary !== null && (
            <ActionButton
              tone="primary"
              label={decision.primary.label}
              busy={decision.pending === "primary"}
              blocked={decision.pending !== null}
              describedBy={props.errorId}
              onSelect={decision.primary.onSelect}
            />
          )}
        </div>
      );
    default:
      return assertNever(decision, "Unknown permission decision");
  }
}

function ActionButton(
  props: Readonly<{
    tone: "primary" | "secondary";
    label: string;
    busy: boolean;
    blocked: boolean;
    describedBy: string | undefined;
    onSelect: () => void;
  }>,
): React.ReactNode {
  return (
    <button
      type="button"
      className="permission-request-button"
      data-tone={props.tone}
      aria-busy={props.busy}
      aria-disabled={props.blocked}
      aria-describedby={props.describedBy}
      onClick={props.blocked ? undefined : props.onSelect}
    >
      {props.busy && (
        <LoaderCircle
          className="permission-request-spin"
          size={16}
          aria-hidden="true"
        />
      )}
      {props.label}
    </button>
  );
}

function isRequired(item: PermissionRequestItem): boolean {
  return item.required;
}

function withRequired(
  items: readonly PermissionRequestItem[],
  selectedIds: readonly string[],
): ReadonlySet<string> {
  const requested = new Set(selectedIds);
  const selected = new Set<string>();
  for (const item of items)
    if (item.required || requested.has(item.id)) selected.add(item.id);
  return selected;
}

function toggleItem(
  context: ItemContext,
  id: string,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const checked = event.currentTarget.checked;
  const next: string[] = [];
  for (const item of context.items) {
    const include =
      item.required ||
      (item.id === id ? checked : context.selected.has(item.id));
    if (include) next.push(item.id);
  }
  context.onSelectionChange(next);
}

function allow(
  onAllow: (selectedIds: readonly string[]) => void,
  selected: ReadonlySet<string>,
): void {
  onAllow([...selected]);
}
