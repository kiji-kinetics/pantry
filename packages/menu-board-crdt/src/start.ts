import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import {
  menuBoardStartStyle,
  type MenuBoardElement,
  type MenuBoardLayout,
  type MenuBoardStart,
} from "./board.ts";
import {
  MenuBoardDoc,
  type MenuBoardCrdtResult,
  type MenuBoardUpdate,
} from "./index.ts";
import { boardTemplate } from "./templates.ts";

export function startMenuBoard(
  board: Readonly<{
    title: string;
    layout: MenuBoardLayout;
    menu: MenuDraftSnapshot;
    start: MenuBoardStart;
  }>,
  inWords: (element: MenuBoardElement) => MenuBoardElement = (element) =>
    element,
): MenuBoardCrdtResult<MenuBoardDoc> {
  const { title, layout, menu, start } = board;
  const created = MenuBoardDoc.create(title, layout);
  if (!created.ok) return created;
  const document = created.value;
  const style = menuBoardStartStyle(start);
  const template = boardTemplate(title, layout, menu, start);
  const steps: readonly (() => MenuBoardCrdtResult<MenuBoardUpdate>)[] = [
    ...(style === null ? [] : [() => document.setStyle(style)]),
    ...(template.pages ?? [])
      .slice(1)
      .map((page) => () => document.addPage(page)),
    ...template.elements.map(
      (element) => () => document.addElement(inWords(element)),
    ),
  ];
  for (const step of steps) {
    const done = step();
    if (done.ok) continue;
    document.destroy();
    return done;
  }
  return created;
}
