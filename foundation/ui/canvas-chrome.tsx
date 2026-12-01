import React from "react";
import { ArrowLeft, ChevronDown, House, Search } from "lucide-react";
import { ActionMenu, type ActionMenuSection } from "./action-menu";
import type { CanvasChrome } from "./console-tools";
import { OverflowToolbar } from "./overflow-toolbar";
import { PantryMark } from "./pantry-mark";
import "./canvas-chrome.css";

/**
 * The top row of a canvas page, where the Portal draws no rail and no top
 * bar: a menu with the way home, and the console's tools (search, appearance,
 * Ask and the account). The page places the two containers; this file owns
 * their look. The Menus editor and the Simulator share it.
 */
export function CanvasMenu(
  props: Readonly<{
    chrome: CanvasChrome;
    /** The name of the page, on the menu's button. */
    label: string;
    /** The open record's name, as the file name in a design tool. */
    title?: string | null;
    /** The page's own menu items, under the way home and the search. */
    sections?: readonly ActionMenuSection[];
    className?: string;
  }>,
): React.ReactNode {
  const { chrome } = props;
  const sections: ActionMenuSection[] = [
    {
      id: "workspace",
      items: [
        ...(chrome.home === null
          ? []
          : [
              {
                id: "home",
                label: "Back to home",
                icon: <House size={16} aria-hidden="true" />,
                onSelect: chrome.home.open,
              },
            ]),
        ...(chrome.search === null
          ? []
          : [
              {
                id: "search",
                label: "Search workspace",
                icon: <Search size={16} aria-hidden="true" />,
                shortcut: "⌘ K",
                onSelect: chrome.search,
              },
            ]),
      ],
    },
    ...(props.sections ?? []),
  ];
  return (
    <div className={`canvas-menu ${props.className ?? ""}`}>
      {chrome.home === null ? null : (
        <button
          type="button"
          className="canvas-menu-back"
          aria-label="Back to home"
          title="Back to home"
          onClick={chrome.home.open}
        >
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
      )}
      <ActionMenu
        label={props.label}
        trigger={
          <button type="button" className="canvas-menu-trigger">
            <span className="canvas-menu-mark" aria-hidden="true">
              <PantryMark />
            </span>
            <span>{props.label}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        }
        sections={sections.filter((section) => section.items.length > 0)}
      />
      {props.title === null || props.title === undefined ? null : (
        <span className="canvas-menu-title" title={props.title}>
          {props.title}
        </span>
      )}
    </div>
  );
}

export function CanvasConsole(
  props: Readonly<{ chrome: CanvasChrome; className?: string }>,
): React.ReactNode {
  return (
    <div
      className={`canvas-console portal-workspace-header ${props.className ?? ""}`}
    >
      <div className="portal-nav">
        <OverflowToolbar
          className="canvas-console-tools"
          items={props.chrome.items}
          overflowLabel="More console tools"
        />
      </div>
    </div>
  );
}
