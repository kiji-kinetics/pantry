import React from "react";
import { LayoutGrid, Plus } from "lucide-react";
import {
  CanvasConsole as SharedCanvasConsole,
  CanvasMenu as SharedCanvasMenu,
} from "@kiji-kinetics/ui/canvas-chrome";
import type { CanvasChrome } from "@kiji-kinetics/ui/console-tools";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import "./canvas-chrome.css";

/**
 * The board editor's own top row on a wide screen, where the Portal draws no
 * rail and no top bar (a canvas page): a menu at the top left with the way
 * home, and the console's tools (search, appearance, Ask and the account) in
 * their own container at the top right. The foundation draws both; this file
 * adds the menu items of the editor and places the two containers.
 */
export function CanvasMenu(
  props: Readonly<{
    chrome: CanvasChrome;
    /** The open board's name, as the file name in a design tool. */
    title: string | null;
    onNewBoard: () => void;
    /** Opens the gallery of every board. */
    onAllBoards: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MENU_BOARD_MESSAGES);
  const language = useLanguage();
  return (
    <SharedCanvasMenu
      className="menu-board-float menu-board-canvas-menu"
      chrome={props.chrome}
      label={workspacePageText("menus", language).title}
      title={props.title}
      sections={[
        {
          id: "boards",
          items: [
            {
              id: "new-board",
              label: messages.newMenu,
              icon: <Plus size={16} aria-hidden="true" />,
              onSelect: props.onNewBoard,
            },
            {
              id: "all-boards",
              label: messages.allMenus,
              icon: <LayoutGrid size={16} aria-hidden="true" />,
              onSelect: props.onAllBoards,
            },
          ],
        },
      ]}
    />
  );
}

export function CanvasConsole(
  props: Readonly<{ chrome: CanvasChrome }>,
): React.ReactNode {
  return (
    <SharedCanvasConsole
      className="menu-board-float menu-board-canvas-console"
      chrome={props.chrome}
    />
  );
}
