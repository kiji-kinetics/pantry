import { MENU_BOARD_SCREENSHOT_INPUT } from "@kiji-kinetics/cafe-control-api";
import { showBoardScreenshot } from "@kiji-kinetics/area-cafe/ui/features/menu-boards/board-screenshot";
import "./page.css";

// The Worker writes the draft into this element (`page.html`). The page then
// drops the draft and its own code: the browser returns the page's HTML with
// the screenshot, and the Worker reads only the report from it.
const input = document.getElementById(MENU_BOARD_SCREENSHOT_INPUT);
const root = document.getElementById("root");
if (input === null || root === null) throw new Error("The page has no draft");
const draft = JSON.parse(input.textContent ?? "");
input.remove();
document.currentScript?.remove();
void showBoardScreenshot(document, root, draft);
