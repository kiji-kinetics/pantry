import React from "react";
import type { MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import {
  MENU_BOARD_DESIGNS,
  MENU_BOARD_TEXT_LIMIT,
  menuBoardStartStyle,
  type MenuBoardDesign,
  type MenuBoardLayout,
  type MenuBoardStart,
} from "@kiji-kinetics/menu-board-crdt/board";
import { templateElements } from "@kiji-kinetics/menu-board-crdt/templates";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { Button } from "@kiji-kinetics/ui/index";
import { MonitorPlay, Ticket } from "lucide-react";
import { controlAnswer, controlWrite } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";
import "./start-board.css";

/**
 * The start screen of a new board (Plan 40B): "Design a menu". The person
 * says where people see the menu, picks a style and names the board. Each
 * style card draws the board that the choice makes, from the shop's own
 * menu and live prices: the card and the server use the same template, so
 * the agent's menu_board_create makes the same board. Every start is a
 * landscape board; the editor's design tools change the layout later, and
 * a blank canvas stays as one quiet choice.
 */

/** Where people see the menu. */
type Use = "counter" | "pickup";

type Option = Readonly<{
  layout: MenuBoardLayout;
  start: MenuBoardStart;
  name: string;
  detail: string;
}>;

const CANVAS: MenuBoardLayout = "canvas_landscape";

const USES: readonly Readonly<{ use: Use; name: string; detail: string; icon: React.ReactNode }>[] = [
  { use: "counter", name: "Above the counter", detail: "A TV that people read", icon: <MonitorPlay size={20} aria-hidden="true" /> },
  { use: "pickup", name: "Pickup codes", detail: "Preparing and ready orders", icon: <Ticket size={20} aria-hidden="true" /> },
];

const DESIGNS = Object.keys(MENU_BOARD_DESIGNS) as MenuBoardDesign[];

const designOption = (design: MenuBoardDesign): Option => ({
  layout: CANVAS,
  start: design,
  name: MENU_BOARD_DESIGNS[design].name,
  detail: MENU_BOARD_DESIGNS[design].detail,
});

/** The styles of each use: the designed menus, and the plain pickup board. */
const STYLES: Readonly<Record<Use, readonly Option[]>> = {
  counter: DESIGNS.filter((design) => MENU_BOARD_DESIGNS[design].arrangement !== "pickup").map(designOption),
  pickup: [
    ...DESIGNS.filter((design) => MENU_BOARD_DESIGNS[design].arrangement === "pickup").map(designOption),
    { layout: "pickup_board", start: "template", name: "Plain", detail: "Two lists of codes" },
  ],
};

const BLANK: Option = { layout: CANVAS, start: "blank", name: "Blank canvas", detail: "" };

const keyOf = (option: Option): string => `${option.layout}:${option.start}`;

export function StartBoard(props: Readonly<{
  organisationId: string;
  /** The buttons that open the Menus sheets: the layer covers the board list. */
  menuLinks?: React.ReactNode;
  /** Null when the shop has no board yet. */
  onCancel: (() => void) | null;
  onCreated: (boardId: string) => Promise<void>;
  /** The shop's menu and its live prices, for the pictures of the styles. */
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  /** The deleted boards, when the shop has no other board: the way to the gallery. */
  deleted?: Readonly<{ count: number; open: () => void }> | null;
}>): React.ReactNode {
  const [use, setUse] = React.useState<Use>("counter");
  const [chosen, setChosen] = React.useState<string>(keyOf(STYLES.counter[0] ?? BLANK));
  const [title, setTitle] = React.useState("Morning menu");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const styles = STYLES[use];
  const option = [...styles, BLANK].find((candidate) => keyOf(candidate) === chosen) ?? styles[0];
  const chooseUse = (next: Use): void => {
    setUse(next);
    const first = STYLES[next][0];
    if (first !== undefined) setChosen(keyOf(first));
  };
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (option === undefined) return;
    setBusy(true);
    setError(null);
    const answer = await controlAnswer(controlWrite(controlPath(props.organisationId, "menu-boards"), "POST", {
      title: title.trim(),
      layout: option.layout,
      start: option.start,
    }));
    setBusy(false);
    const raw = answer.body;
    if (answer.ok && isRecord(raw) && isRecord(raw.board) && typeof raw.board.boardId === "string") {
      await props.onCreated(raw.board.boardId);
      return;
    }
    const code = isRecord(raw) ? raw.error : undefined;
    setError(code === "organisation_role_insufficient"
      ? "Only staff, admins and owners can make a menu."
      : code === "menu_board_limit"
        ? "This shop has 12 menus. Delete one before you make another."
        : "The menu could not be made. Try again.");
  };
  const items = props.menu.items.length;
  const sections = props.menu.sections.length;
  const shownTitle = title.trim().length === 0 ? "Menu" : title.trim();
  return <div className="menu-board-start-layer">
    <form className="menu-boards-new menu-board-start" aria-label="Design a menu" onSubmit={(event) => void submit(event)}>
      <header>
        <div>
          <h2>Design a menu</h2>
          <p>{items === 1 ? "1 product" : `${items} products`} · {sections === 1 ? "1 section" : `${sections} sections`}</p>
        </div>
        {props.menuLinks === undefined ? null : <div className="menu-board-start-tabs">{props.menuLinks}</div>}
      </header>
      <fieldset className="menu-board-start-grid">
        <legend>Where do people see it?</legend>
        {USES.map((entry) => <label key={entry.use} className="menu-board-start-card menu-board-start-use">
          <input
            type="radio"
            name="menu-board-use"
            value={entry.use}
            checked={use === entry.use}
            onChange={() => chooseUse(entry.use)}
          />
          <span className="menu-board-start-icon">{entry.icon}</span>
          <span className="menu-board-start-name">{entry.name}</span>
          <span className="menu-board-start-detail">{entry.detail}</span>
        </label>)}
      </fieldset>
      <fieldset className="menu-board-start-grid">
        <legend>Pick a style</legend>
        {styles.map((candidate) => <label key={keyOf(candidate)} className="menu-board-start-card">
          <input
            type="radio"
            name="menu-board-start"
            value={keyOf(candidate)}
            data-layout={candidate.layout}
            checked={keyOf(candidate) === chosen}
            onChange={() => setChosen(keyOf(candidate))}
          />
          <StylePicture option={candidate} title={shownTitle} menu={props.menu} facts={props.facts} />
          <span className="menu-board-start-name">{candidate.name}</span>
          <span className="menu-board-start-detail">{candidate.detail}</span>
        </label>)}
      </fieldset>
      <footer>
        <label className="menu-board-start-title">
          <span>Name</span>
          <input value={title} maxLength={MENU_BOARD_TEXT_LIMIT} required onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="menu-board-start-blank">
          <input
            type="radio"
            name="menu-board-start"
            value={keyOf(BLANK)}
            data-layout={BLANK.layout}
            checked={keyOf(BLANK) === chosen}
            onChange={() => setChosen(keyOf(BLANK))}
          />
          Start from a blank canvas
        </label>
        {props.onCancel === null ? null : <Button onClick={props.onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={busy || title.trim().length === 0 || option === undefined}>
          {busy ? "Creating…" : "Create menu"}
        </Button>
      </footer>
      {error === null ? null : <p className="description-draft-error" role="alert">{error}</p>}
    </form>
    {props.deleted === undefined || props.deleted === null ? null : <p className="menu-board-start-deleted">
      <button type="button" className="menu-board-text-button" onClick={props.deleted.open}>
        {props.deleted.count === 1 ? "1 deleted menu" : `${props.deleted.count} deleted menus`}
      </button>
      You can restore a deleted menu.
    </p>}
  </div>;
}

/** The board that a style makes, drawn small from the shop's own menu. */
function StylePicture(props: Readonly<{
  option: Option;
  title: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
}>): React.ReactNode {
  const { option, title, menu } = props;
  const content = React.useMemo(() => draftBoardContent({
    title,
    layout: option.layout,
    style: startStyle(option.start),
    elements: templateElements(title, option.layout, menu, option.start),
  }, menu), [option, title, menu]);
  return <span className="menu-board-start-picture" aria-hidden="true" inert>
    <ScaledBoard content={content} facts={{ facts: props.facts, verified: true, pickup: SAMPLE_PICKUP }} fill />
  </span>;
}

/** The style tokens that a start sets, as the server sets them on the new board. */
function startStyle(start: MenuBoardStart): Record<string, string | number> {
  const style: Record<string, string | number> = {};
  for (const [token, value] of Object.entries(menuBoardStartStyle(start) ?? {}))
    if (value !== null && value !== undefined) style[token] = value;
  return style;
}
