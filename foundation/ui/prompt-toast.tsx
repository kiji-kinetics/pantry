import React from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  KeyRound,
  LoaderCircle,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "./language";
import "./prompt-toast.css";

const MESSAGES = defineMessages({
  en: { openRequest: " Open the request." },
  ja: { openRequest: " リクエストを開きます。" },
});

type PromptToastTone = "waiting" | "loading" | "success" | "denied" | "failure";

export type PromptToastView = Readonly<{
  tone: PromptToastTone;
  title: string;
  message: string | null;
}>;

export type PromptToastOptions = Readonly<{
  onOpen: (() => void) | null;
  hidden: boolean;
  returnFocus: HTMLElement | null;
  onSettledClose: (() => void) | null;
}>;

const SETTLED_MS = 5000;

export function showPromptToast(
  id: string,
  view: PromptToastView,
  options: PromptToastOptions,
): void {
  const settled =
    view.tone === "success" ||
    view.tone === "denied" ||
    (view.tone === "failure" && options.onOpen === null);
  const closed = (): void => {
    restoreFocus(id, options.returnFocus);
    if (settled) options.onSettledClose?.();
  };
  toast.custom(
    () => (
      <PromptToast
        id={id}
        view={view}
        onOpen={options.onOpen}
        hidden={options.hidden}
      />
    ),
    {
      id,
      duration: settled ? SETTLED_MS : Infinity,
      dismissible: settled,
      className: "prompt-toast-host",
      style: HOST_STYLE,
      onDismiss: closed,
      onAutoClose: closed,
    },
  );
}

export function dismissPromptToast(id: string): void {
  const host = promptToastHost(id);
  if (host !== null) host.style.opacity = "0";
  toast.dismiss(id);
}

export async function promptToastCard(id: string): Promise<HTMLElement | null> {
  for (let frame = 0; frame < 30; frame += 1) {
    await nextFrame();
    const host = promptToastHost(id);
    const card = host?.querySelector<HTMLElement>(".prompt-toast") ?? null;
    if (host !== null && card !== null && host.dataset.mounted === "true") {
      host.dataset.promptPlaced = "";
      return card;
    }
  }
  return null;
}

export function revealPromptToast(card: HTMLElement): void {
  delete card.dataset.hidden;
  const host = card.closest<HTMLElement>("[data-sonner-toast]");
  if (host !== null) delete host.dataset.promptPlaced;
}

export function promptToastControl(card: HTMLElement): HTMLElement | null {
  return card.querySelector<HTMLElement>("button.prompt-toast-body");
}

const HOST_STYLE: React.CSSProperties = {
  background: "transparent",
  border: 0,
  boxShadow: "none",
  padding: 0,
};

function PromptToast(
  props: Readonly<{
    id: string;
    view: PromptToastView;
    onOpen: (() => void) | null;
    hidden: boolean;
  }>,
): React.ReactNode {
  const { view } = props;
  const messages = useMessages(MESSAGES);
  const body = (
    <>
      <span
        key={`icon-${view.tone}`}
        className="prompt-toast-icon"
        aria-hidden="true"
      >
        <ToneIcon tone={view.tone} />
      </span>
      <span key={`copy-${view.tone}`} className="prompt-toast-copy">
        <span className="prompt-toast-title">{view.title}</span>
        {view.message === null ? null : (
          <span className="prompt-toast-message">{view.message}</span>
        )}
      </span>
      {props.onOpen === null ? null : (
        <>
          <span className="prompt-toast-open" aria-hidden="true">
            <Maximize2 size={14} />
          </span>
          <span className="visually-hidden">{messages.openRequest}</span>
        </>
      )}
    </>
  );
  return (
    <div
      className="prompt-toast"
      data-prompt-toast={props.id}
      data-tone={view.tone}
      data-hidden={props.hidden ? "" : undefined}
      aria-busy={view.tone === "loading"}
    >
      {props.onOpen === null ? (
        <div className="prompt-toast-body">{body}</div>
      ) : (
        <button
          type="button"
          className="prompt-toast-body"
          onClick={props.onOpen}
        >
          {body}
        </button>
      )}
    </div>
  );
}

function ToneIcon(props: Readonly<{ tone: PromptToastTone }>): React.ReactNode {
  switch (props.tone) {
    case "waiting":
      return <KeyRound size={16} />;
    case "loading":
      return <LoaderCircle size={16} className="prompt-toast-spin" />;
    case "success":
      return <CircleCheck size={16} />;
    case "denied":
      return <CircleX size={16} />;
    case "failure":
      return <CircleAlert size={16} />;
    default:
      return assertNever(props.tone, "Unknown prompt toast tone");
  }
}

export function promptToastElement(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-sonner-toast] [data-prompt-toast="${CSS.escape(id)}"]`,
  );
}

function promptToastHost(id: string): HTMLElement | null {
  return (
    promptToastElement(id)?.closest<HTMLElement>("[data-sonner-toast]") ?? null
  );
}

function restoreFocus(id: string, target: HTMLElement | null): void {
  if (target === null || !target.isConnected) return;
  const active = document.activeElement;
  const inside =
    active === null ||
    active === document.body ||
    promptToastHost(id)?.contains(active) === true;
  if (inside) target.focus({ preventScroll: true });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
