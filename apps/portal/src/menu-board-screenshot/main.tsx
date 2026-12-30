import { MENU_BOARD_SCREENSHOT_INPUT } from "@kiji-kinetics/cafe-control-api";
import { showBoardScreenshot } from "@kiji-kinetics/area-cafe/ui/features/menu-boards/board-screenshot";
import "./page.css";

const input = document.getElementById(MENU_BOARD_SCREENSHOT_INPUT);
const root = document.getElementById("root");
if (input === null || root === null) throw new Error("The page has no draft");
const draft = JSON.parse(input.textContent ?? "");
input.remove();
document.currentScript?.remove();
void showBoardScreenshot(document, root, draft);
