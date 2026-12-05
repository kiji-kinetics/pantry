import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  archiveMenuBoardForEmbeddedHarness,
  createMenuBoardForEmbeddedHarness,
  editMenuBoardForEmbeddedHarness,
  editMenuDraftForEmbeddedHarness,
  readMenuBoardsForEmbeddedHarness,
  readMenuDraftForEmbeddedHarness,
  readMenuStockItemsForEmbeddedHarness,
  translateMenuBoardForEmbeddedHarness,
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
    editMenuDraft: tool(editMenuDraftForEmbeddedHarness),
    readMenuBoards: tool(readMenuBoardsForEmbeddedHarness),
    editMenuBoard: tool(editMenuBoardForEmbeddedHarness),
    translateMenuBoard: tool(translateMenuBoardForEmbeddedHarness),
    createMenuBoard: tool(createMenuBoardForEmbeddedHarness),
    archiveMenuBoard: tool(archiveMenuBoardForEmbeddedHarness),
  };
}
