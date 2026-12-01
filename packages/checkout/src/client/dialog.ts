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
  close(): void;
}>;

/**
 * Shows the frame in a modal dialog of the page. `onDismiss`: the buyer
 * pressed Escape on the page, or outside of the dialog.
 */
export function showDialog(
  frame: HTMLIFrameElement,
  title: string,
  onDismiss: () => void,
): Dialog {
  addStyles();
  const dialog = document.createElement("dialog");
  dialog.className = CLASS;
  dialog.setAttribute("aria-label", title);
  frame.style.height = "160px";
  dialog.append(frame);
  const before = document.activeElement;
  let height = 160;
  const fit = (): void => {
    const room = Math.max(120, window.innerHeight - 2 * MARGIN);
    frame.style.height = `${Math.min(Math.ceil(height), room)}px`;
  };
  // The browser's own close would end the dialog with no result.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    onDismiss();
  });
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedOutside = event.target === dialog;
  });
  dialog.addEventListener("pointerup", (event) => {
    if (pressedOutside && event.target === dialog) onDismiss();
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
    close() {
      window.removeEventListener("resize", fit);
      dialog.close();
      dialog.remove();
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    },
  };
}
