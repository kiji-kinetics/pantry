import { installDemoBackend } from "./backend";
import { startDemoClock } from "./clock";
import { DEMO_ROOT } from "./entry";

/*
 * Starts the demo in this tab. The session cookie that a write needs exists
 * only below the demo's own address, so a real session is never touched. No
 * label marks the demo (the owner removed it on 3 December 2026): the
 * address `/demo/exit` ends it.
 */
export function startDemo(): void {
  startDemoClock();
  installDemoBackend();
  document.cookie = `pantry_csrf=demo; path=${DEMO_ROOT}; SameSite=Strict`;
}
