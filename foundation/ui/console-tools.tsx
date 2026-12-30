import React from "react";

import type { ToolbarItem } from "./overflow-toolbar";

type ConsoleTools = Readonly<{
  dockItems: readonly ToolbarItem[];
  canvasItems: readonly ToolbarItem[];
  dock: () => () => void;
  canvas: () => () => void;
  home: CanvasHome | null;
  search: (() => void) | null;
}>;

type CanvasHome = Readonly<{ href: string; open: () => void }>;

export type CanvasChrome = Readonly<{
  items: readonly ToolbarItem[];
  home: CanvasHome | null;
  search: (() => void) | null;
}>;

const ConsoleToolsContext = React.createContext<ConsoleTools | null>(null);

export const ConsoleToolsProvider = ConsoleToolsContext.Provider;

export function ConsoleToolsGate(
  props: Readonly<{ active: boolean; children: React.ReactNode }>,
): React.ReactNode {
  const tools = React.useContext(ConsoleToolsContext);
  return (
    <ConsoleToolsContext.Provider value={props.active ? tools : null}>
      {props.children}
    </ConsoleToolsContext.Provider>
  );
}

const CONSOLE_DOCK_QUERY = "(min-width: 1161px)";

export function useConsoleDock(): readonly ToolbarItem[] | null {
  const tools = React.useContext(ConsoleToolsContext);
  const wide = useMediaQuery(CONSOLE_DOCK_QUERY);
  const dock = tools?.dock;
  React.useEffect(dockWhenWide.bind(null, dock ?? null, wide), [dock, wide]);
  return tools !== null && wide ? tools.dockItems : null;
}

export function useCanvasChrome(): CanvasChrome | null {
  const tools = React.useContext(ConsoleToolsContext);
  const wide = useMediaQuery(CONSOLE_DOCK_QUERY);
  const canvas = tools?.canvas;
  React.useEffect(dockWhenWide.bind(null, canvas ?? null, wide), [
    canvas,
    wide,
  ]);
  return tools !== null && wide
    ? { items: tools.canvasItems, home: tools.home, search: tools.search }
    : null;
}

function dockWhenWide(
  dock: (() => () => void) | null,
  wide: boolean,
): (() => void) | undefined {
  if (dock === null || !wide) return undefined;
  return dock();
}

function useMediaQuery(query: string): boolean {
  return React.useSyncExternalStore(
    subscribeMedia.bind(null, query),
    mediaMatches.bind(null, query),
    noMatch,
  );
}

function subscribeMedia(query: string, changed: () => void): () => void {
  if (typeof window.matchMedia !== "function") return noop;
  const media = window.matchMedia(query);
  media.addEventListener("change", changed);
  return media.removeEventListener.bind(media, "change", changed);
}

function mediaMatches(query: string): boolean {
  return (
    typeof window.matchMedia === "function" && window.matchMedia(query).matches
  );
}

function noMatch(): boolean {
  return false;
}

function noop(): void {}
