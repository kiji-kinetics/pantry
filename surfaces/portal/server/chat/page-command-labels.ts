import {
  COSTS_SURFACE,
  PORTAL_PAGE_LABELS,
  PORTAL_SURFACE,
  REGISTER_SURFACE,
  SCREEN_SURFACE,
  type PageViewCommand,
  type SurfacePageCommandV1,
} from "@kiji-kinetics/control-api";
import { CHAT_TOOL_TEXTS } from "@kiji-kinetics/control-api/texts/chat-tools";

// A word of a tool step that has its Japanese in `CHAT_TOOL_TEXTS` (Plan 101).
const chatToolText = CHAT_TOOL_TEXTS.text;

/**
 * How a chat names an agent command on a Portal page (Plan 87 phase 4). The
 * commands change only the view, so the chat shows them as reads.
 */
export function pageCommandDestination(command: SurfacePageCommandV1): string {
  if (command.surface === COSTS_SURFACE) return chatToolText("Costs & margins");
  if (command.surface === REGISTER_SURFACE)
    return chatToolText("Café Register");
  // "Portal" is a name: it stays the same in each language.
  if (command.surface === PORTAL_SURFACE || command.surface === SCREEN_SURFACE)
    return "Portal";
  return chatToolText("Kitchen");
}

export function pageCommandAction(command: SurfacePageCommandV1): string {
  return chatToolText(PAGE_ACTIONS[command.command.name]);
}

export function pageCommandObject(command: SurfacePageCommandV1): string {
  return pageObject(command.command);
}

export function pageCommandSummary(command: SurfacePageCommandV1): string {
  return chatToolText(
    "{action} on {destination}: {object}. Nothing was saved.",
    {
      action: pageCommandAction(command),
      destination: pageCommandDestination(command),
      object: pageCommandObject(command),
    },
  );
}

const PAGE_ACTIONS = {
  open_tab: "Open tab",
  filter_category: "Filter by category",
  select_product: "Select product",
  configure_pastry_bench: "Configure pie pastry bench",
  prepare_pastry_bench: "Run pie pastry bench simulation",
  register_add_item: "Stage item in Register basket",
  register_update_line: "Update Register basket quantity",
  register_remove_line: "Remove line from Register basket",
  register_clear_basket: "Clear Register basket",
  open_page: "Open page",
  read_screen: "Read the screen",
} as const satisfies Record<PageViewCommand["name"], string>;

const TAB_NAMES = {
  margins: "Product Margins",
  weekly: "Mon–Sun Plan",
  pricing: "Price Test",
  recipes: "Recipe Costs",
  actuals: "Plan vs Actuals",
  forecast: "12-Week P&L & Cash",
  supplies: "Supplier Pack Prices",
} as const;

function pageObject(command: PageViewCommand): string {
  switch (command.name) {
    case "open_tab":
      return chatToolText(TAB_NAMES[command.tab]);
    case "filter_category":
      return command.category === "all"
        ? chatToolText("All items")
        : command.category;
    case "select_product":
      return command.productId;
    case "configure_pastry_bench": {
      // The parts are ids and numbers; they stay as they are.
      const parts: string[] = [];
      if (command.pieType !== undefined) parts.push(command.pieType);
      if (command.targetThicknessMm !== undefined)
        parts.push(`${command.targetThicknessMm.toFixed(1)} mm`);
      if (command.crimpForceN !== undefined)
        parts.push(`${command.crimpForceN} N crimp`);
      if (command.faultCheck !== undefined) parts.push(command.faultCheck);
      if (command.cameraPreset !== undefined)
        parts.push(`${command.cameraPreset} view`);
      return parts.length > 0
        ? parts.join(" · ")
        : chatToolText("Pie pastry bench");
    }
    case "prepare_pastry_bench":
      return chatToolText(
        "MuJoCo 4.0.0 3D dough press, deformable shortcrust, puff lid & Maruzen oven",
      );
    case "register_add_item":
      return `${command.menuEntryId} × ${command.quantity ?? 1}`;
    case "register_update_line":
      return `${command.lineKey} → ${command.quantity}`;
    case "register_remove_line":
      return command.lineKey;
    case "register_clear_basket":
      return chatToolText("All staged items");
    case "read_screen":
      return chatToolText("Changes that are not saved");
    case "open_page": {
      // The record, the tab and the filter are ids and typed words.
      const { recordId, tab, filter } = command;
      return [recordId, tab, filter].reduce<string>(
        (page, part) =>
          part === undefined || part === ""
            ? page
            : chatToolText("{page} › {record}", { page, record: part }),
        chatToolText(PORTAL_PAGE_LABELS[command.page]),
      );
    }
  }
}
