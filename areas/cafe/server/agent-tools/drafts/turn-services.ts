import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  readMenuBoardsForEmbeddedHarness,
  readMenuDraftForEmbeddedHarness,
  readMenuStockItemsForEmbeddedHarness,
  screenshotMenuBoardForEmbeddedHarness,
} from "./handlers";

/**
 * What Café gives to one turn for the menu tools. Commerce gives the price
 * proposal of the same family.
 */
export function menuToolServices(turn: ToolTurnContext) {
  const tool = withToolContext(turn);
  return {
    readMenuDraft: tool(readMenuDraftForEmbeddedHarness),
    readMenuStockItems: tool(readMenuStockItemsForEmbeddedHarness),
    readMenuBoards: tool(readMenuBoardsForEmbeddedHarness),
    screenshotMenuBoard: tool(screenshotMenuBoardForEmbeddedHarness),
  };
}
