import {
  DEMO_ROOT,
  isDemoPage,
} from "@kiji-kinetics/surface-portal/ui/demo-organisation";

import { installDemoBackend } from "./backend";
import { startDemoClock } from "./clock";
import { showDemoVoiceButton } from "./voice";
import { ORGANISATION_ID } from "./workspace";

/*
 * Starts the demo in this tab. The session cookie that a write needs exists
 * only below the demo's own address, so a real session is never touched. No
 * label marks the demo (the owner removed it on 3 December 2026): a page
 * outside the demo ends it. The voice button shows on each page, with voice
 * control off for the workspace (`voice.ts`).
 */
export function startDemo(): void {
  startDemoClock();
  installDemoBackend();
  loadPagesOutsideTheDemo();
  document.cookie = `pantry_csrf=demo; path=${DEMO_ROOT}; SameSite=Strict`;
  showDemoVoiceButton(ORGANISATION_ID);
}

/**
 * The router opens a page in the same document, and the demo answers each
 * read of that document. A page outside the demo, such as the Organisations
 * page, must show the person's own records, so the tab loads it again from
 * Pantry. The router writes the address before it draws the page, so the
 * page is hidden before the demo can answer one of its reads.
 */
function loadPagesOutsideTheDemo(): void {
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  history.pushState = (data, unused, url) => {
    push(data, unused, url);
    reloadOutsideTheDemo();
  };
  history.replaceState = (data, unused, url) => {
    replace(data, unused, url);
    reloadOutsideTheDemo();
  };
}

function reloadOutsideTheDemo(): void {
  if (isDemoPage(location.pathname)) return;
  document.getElementById("root")?.style.setProperty("visibility", "hidden");
  location.reload();
}
