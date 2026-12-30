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

export function CanvasMenu(
  props: Readonly<{
    chrome: CanvasChrome;
    title: string | null;
    onNewBoard: () => void;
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
