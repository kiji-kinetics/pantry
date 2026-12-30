import type { FrameMessage, OpenMessage } from "../shared/protocol.ts";
import type { Texts } from "./texts.ts";
import { el, showRoot, type Child } from "./view.ts";

export type Screen = Readonly<{
  isCurrent(): boolean;
  onLeave(work: () => void): void;
}>;

export type Shell = Readonly<{
  show(
    children: readonly Child[],
    next?: Readonly<{ focus?: HTMLElement | null; announce?: string }>,
  ): Screen;
  current(): Pick<Screen, "isCurrent">;
  say(text: string): void;
}>;

export function createShell(
  open: OpenMessage,
  texts: Texts,
  send: (message: FrameMessage) => void,
  onClose: () => void,
  onEscape: () => void,
): Shell {
  const body = el("div", { className: "page" });
  const status = el("p", {
    className: "status",
    attributes: { role: "status", "aria-live": "polite" },
  });
  const announcer = el("p", {
    className: "read-only",
    attributes: { "aria-live": "polite" },
  });
  const modal = open.presentation === "modal";
  document.title = texts.title;
  showRoot(
    el(
      "main",
      {
        className: "frame",
        attributes: {
          "data-layout": open.layout,
          "data-presentation": open.presentation,
        },
      },
      el(
        "div",
        { className: "head" },
        el("h1", { textContent: texts.title }),
        modal
          ? el(
              "button",
              {
                className: "icon-button",
                type: "button",
                onclick: onClose,
                attributes: { "aria-label": texts.close },
              },
              icon("M5 5l14 14M19 5L5 19"),
            )
          : null,
      ),
      body,
      status,
      announcer,
    ),
    open,
    (height) => send({ type: "size", height }),
  );
  if (modal)
    document.addEventListener("keydown", (event) => {
      const converting = event.isComposing || event.keyCode === 229;
      if (event.key === "Escape" && !event.defaultPrevented && !converting)
        onEscape();
    });

  let current = 0;
  let leave: (() => void)[] = [];
  return {
    say(text) {
      status.textContent = text;
    },
    current() {
      const own = current;
      return { isCurrent: () => own === current };
    },
    show(children, next = {}) {
      const own = ++current;
      const ends = leave;
      leave = [];
      for (const end of ends) end();
      const hadFocus = document.hasFocus();
      body.replaceChildren(...children.filter((child) => child !== null));
      status.textContent = "";
      announcer.textContent = next.announce ?? "";
      if (hadFocus) next.focus?.focus();
      return {
        isCurrent: () => own === current,
        onLeave(end) {
          if (own === current) leave.push(end);
          else end();
        },
      };
    },
  };
}

export function icon(path: string): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  const line = document.createElementNS(namespace, "path");
  for (const [name, value] of [
    ["viewBox", "0 0 24 24"],
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
    ["aria-hidden", "true"],
  ] as const)
    svg.setAttribute(name, value);
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}
