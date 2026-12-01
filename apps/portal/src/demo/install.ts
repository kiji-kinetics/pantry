import { installDemoBackend } from "./backend";
import { startDemoClock } from "./clock";
import { DEMO_ROOT } from "./entry";

/*
 * Starts the demo in this tab. The session cookie that a write needs exists
 * only below the demo's own address, so a real session is never touched.
 */
export function startDemo(): void {
  startDemoClock();
  installDemoBackend();
  document.cookie = `pantry_csrf=demo; path=${DEMO_ROOT}; SameSite=Strict`;
  showExampleLabel();
}

/** Each page of the demo says that its data is an example. */
function showExampleLabel(): void {
  const label = document.createElement("a");
  label.href = "/demo/exit";
  label.textContent = "Example data · Exit";
  label.setAttribute("aria-label", "Example data. Exit the demo.");
  label.style.cssText =
    "position:fixed;left:14px;bottom:76px;z-index:2147483000;" +
    "padding:4px 12px;border-radius:999px;font:500 12px/1.5 system-ui,sans-serif;" +
    "color:#fff;background:rgb(32 33 36 / 82%);text-decoration:none";
  document.body.append(label);
}
