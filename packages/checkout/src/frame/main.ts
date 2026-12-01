import { acceptPage } from "../shared/transport.ts";
import {
  parseCommand,
  parseOpen,
  type FrameMessage,
  type PageCommand,
} from "../shared/protocol.ts";
import { runDrawn } from "./drawn.ts";
import { createEngine } from "./engine.ts";
import { runHeadless } from "./headless.ts";
import { FRAME_CSS } from "./styles.ts";
import { textsFor } from "./texts.ts";
import { el } from "./view.ts";

const sheet = new CSSStyleSheet();
sheet.replaceSync(FRAME_CSS);
document.adoptedStyleSheets = [sheet];

const [, , merchant = "", storefront = ""] = location.pathname.split("/");
const base = `${location.origin}/frame/${merchant}/${storefront}/`;

if (window.parent === window)
  // A provider sent the buyer back in a tab of its own. The checkout is in the
  // shop's tab.
  document.body.append(
    el(
      "main",
      { className: "frame" },
      ...(["ja", "en"] as const).map((locale) =>
        el("p", {
          lang: locale,
          textContent: textsFor(locale).returned,
        }),
      ),
    ),
  );

acceptPage(({ parentOrigin, send }) => {
  let command: ((message: PageCommand) => void) | null = null;
  let started = false;
  return (body) => {
    if (started) {
      const message = command === null ? null : parseCommand(body);
      if (message !== null) command?.(message);
      return;
    }
    const open = parseOpen(body);
    if (open === null) return;
    started = true;
    const returnUrl = `${base}return`;
    const engine = createEngine({
      merchantId: decodeURIComponent(merchant),
      storefrontId: decodeURIComponent(storefront),
      checkoutId: open.checkoutId,
      token: open.token,
      parentOrigin,
      returnUrl,
    });
    const tell = (message: FrameMessage): void => send(message);
    if (open.presentation === "headless")
      command = runHeadless(open, engine, returnUrl, tell);
    else runDrawn(open, engine, returnUrl, tell);
  };
});
