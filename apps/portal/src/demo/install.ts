import {
  DEMO_ROOT,
  isDemoPage,
} from "@kiji-kinetics/surface-portal/ui/demo-organisation";
import { clearBenchTimers } from "@kiji-kinetics/ui/bench-timers";

import { installDemoBackend } from "./backend";
import { startDemoClock } from "./clock";
import { showDemoVoiceButton } from "./voice";
import { ORGANISATION_ID } from "./workspace";

export function startDemo(): void {
  startDemoClock();
  clearBenchTimers(ORGANISATION_ID);
  installDemoBackend();
  loadPagesOutsideTheDemo();
  document.cookie = `pantry_csrf=demo; path=${DEMO_ROOT}; SameSite=Strict`;
  showDemoVoiceButton(ORGANISATION_ID);
}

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
