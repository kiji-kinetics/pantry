import { FRAME_WIDTH } from "../shared/protocol.ts";

const CLASS = "purin-checkout-dialog";
const MARGIN = 16;

const STYLES = `
.${CLASS} {
  box-sizing: border-box; width: min(${FRAME_WIDTH}px, calc(100vw - ${2 * MARGIN}px)); max-width: none;
  max-height: calc(100dvh - ${2 * MARGIN}px); margin: auto; padding: 0; border: 0; border-radius: 14px;
  overflow: hidden; background: #ffffff; box-shadow: 0 12px 40px rgb(0 0 0 / 0.24); color-scheme: light;
}
.${CLASS}::backdrop { background: rgb(20 16 12 / 0.5); }
.${CLASS}:focus { outline: none; }
.${CLASS} > button {
  display: block; width: 100%; min-height: 44px; padding: 0 16px; border: 0; border-bottom: 1px solid #d9d2cb;
  background: #ffffff; color: #231f1c; font: 600 15px/1.4 system-ui, sans-serif; text-align: right; cursor: pointer;
}
.${CLASS} > button[hidden] { display: none; }
`;

let styles: CSSStyleSheet | null = null;

function addStyles(): void {
  if (styles === null) {
    styles = new CSSStyleSheet();
    styles.replaceSync(STYLES);
  }
  if (!document.adoptedStyleSheets.includes(styles))
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, styles];
}

export type Dialog = Readonly<{
  resize(height: number): void;
  /**
   * The frame shows a page that is not ours, such as a bank's check, or
   * nothing. Then the dialog has its own close button.
   */
  away(away: boolean): void;
  close(): void;
}>;

/** How the buyer asked to leave: with the keyboard, or beside the dialog. */
export type Leave = "escape" | "outside" | "button";

/**
 * Shows the frame in a modal dialog of the page. `mayLeave` decides whether
 * the buyer can leave it now, and `onLeave` ends it.
 */
export function showDialog(
  frame: HTMLIFrameElement,
  texts: Readonly<{ title: string; close: string }>,
  handlers: Readonly<{
    mayLeave(how: Leave): boolean;
    onLeave(): void;
  }>,
): Dialog {
  addStyles();
  const dialog = document.createElement("dialog");
  dialog.className = CLASS;
  dialog.setAttribute("aria-label", texts.title);
  frame.style.height = "160px";
  const leave = (how: Leave): void => {
    if (handlers.mayLeave(how)) handlers.onLeave();
  };
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = texts.close;
  button.hidden = true;
  button.onclick = () => leave("button");
  dialog.append(button, frame);
  const before = document.activeElement;
  let height = 160;
  const fit = (): void => {
    const room = Math.max(
      120,
      window.innerHeight - 2 * MARGIN - button.offsetHeight,
    );
    frame.style.height = `${Math.min(Math.ceil(height), room)}px`;
  };
  // The browser's own close would end the dialog with no result.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    leave("escape");
  });
  // A browser closes the dialog at a second Escape or a back gesture, also
  // when the first was prevented.
  let closing = false;
  dialog.addEventListener("close", () => {
    if (closing) return;
    if (handlers.mayLeave("escape")) handlers.onLeave();
    else dialog.showModal();
  });
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedOutside = event.target === dialog;
  });
  dialog.addEventListener("pointerup", (event) => {
    if (pressedOutside && event.target === dialog) leave("outside");
    pressedOutside = false;
  });
  window.addEventListener("resize", fit);
  document.body.append(dialog);
  dialog.showModal();
  frame.focus();
  return {
    resize(next) {
      height = next;
      fit();
    },
    away(away) {
      button.hidden = !away;
      // A page that is not ours gives no height: it gets the room there is.
      if (away) height = Math.max(height, 640);
      fit();
    },
    close() {
      closing = true;
      window.removeEventListener("resize", fit);
      dialog.close();
      dialog.remove();
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    },
  };
}
