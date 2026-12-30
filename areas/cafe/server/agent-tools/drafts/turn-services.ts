import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  readMenuBoardsForEmbeddedHarness,
  readMenuDraftForEmbeddedHarness,
  readMenuStockItemsForEmbeddedHarness,
  screenshotMenuBoardForEmbeddedHarness,
} from "./handlers";

export function menuToolServices(turn: ToolTurnContext) {
  const tool = withToolContext(turn);
  return {
    readMenuDraft: tool(readMenuDraftForEmbeddedHarness),
    readMenuStockItems: tool(readMenuStockItemsForEmbeddedHarness),
    readMenuBoards: tool(readMenuBoardsForEmbeddedHarness),
    screenshotMenuBoard: tool(screenshotMenuBoardForEmbeddedHarness),
  };
}
