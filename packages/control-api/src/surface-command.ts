import { Type, type Static } from "typebox";
import {
  literalUnion,
  recordParser,
  NonNegativeInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { KITCHEN_SURFACE, surfaceName } from "./surface-observation.ts";
import { COSTS_TABS, PORTAL_OPEN_PAGES } from "./portal-pages.ts";

/**
 * A command that the agent runs on a Portal page in the person's browser
 * (Plan 87 phase 4). It changes only the view, as the person's own clicks
 * do: a save stays a tool with its own approval and receipt. It names the
 * page instance of the observation that the request carried, so a command
 * never lands on a page that the person opened later.
 */
export const COSTS_SURFACE = "costs";
export const REGISTER_SURFACE = "register";

/**
 * The Portal frame around every page. Its command opens a page beside the
 * chat, as the person's click on the navigation does. It goes to the frame,
 * not to a page instance, so it names no target.
 */
export const PORTAL_SURFACE = "portal";

/** The command of the Portal frame. */
export const PORTAL_NAVIGATION_COMMANDS = ["open_page"] as const;

/**
 * The page on the person's screen, whatever page it is. Its command reads
 * what only the browser has: changes that are not saved, or a basket. A page
 * lists it when it has such a view, and the message says only that it has.
 */
export const SCREEN_SURFACE = "screen";
export const SCREEN_READ_COMMAND = "read_screen";

/** The view commands of Costs & margins, as the observation lists them. */
export const COSTS_VIEW_COMMANDS = [
  "open_tab",
  "filter_category",
  "select_product",
] as const;

/** The view commands of the Kitchen Pie Pastry Bench workspace. */
export const PASTRY_BENCH_VIEW_COMMANDS = [
  "configure_pastry_bench",
  "prepare_pastry_bench",
] as const;

/** The view commands of Café › Register (Plan 90): basket staging only, zero money movement. */
export const REGISTER_VIEW_COMMANDS = [
  "register_add_item",
  "register_update_line",
  "register_remove_line",
  "register_clear_basket",
] as const;

const identifier = textLimit(Type.String({ minLength: 1, maxLength: 200 }));

const costsViewCommandSchema = Type.Union([
  Type.Object({
    name: Type.Literal("open_tab"),
    tab: literalUnion(COSTS_TABS),
  }),
  Type.Object({
    name: Type.Literal("filter_category"),
    /** `all`, or a product type that the page shows as a filter chip. */
    category: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    name: Type.Literal("select_product"),
    productId: identifier,
  }),
]);

export const PASTRY_BENCH_CONFIGURE_FIELDS = {
  pieType: Type.Optional(
    Type.Union([
      Type.Literal("steak-and-pepper"),
      Type.Literal("beef-and-carotte"),
      Type.Literal("curry-chicken"),
    ]),
  ),
  targetThicknessMm: Type.Optional(
    Type.Union([Type.Literal(2.5), Type.Literal(3.0), Type.Literal(3.5)]),
  ),
  crimpForceN: Type.Optional(
    Type.Union([Type.Literal(36), Type.Literal(42), Type.Literal(52)]),
  ),
  faultCheck: Type.Optional(
    Type.Union([Type.Literal("none"), Type.Literal("unfloured-bench")]),
  ),
  cameraPreset: Type.Optional(
    Type.Union([
      Type.Literal("bench"),
      Type.Literal("dough-block"),
      Type.Literal("tin-cavity"),
      Type.Literal("roller"),
      Type.Literal("overhead"),
      Type.Literal("oven"),
    ]),
  ),
};

const pastryBenchViewCommandSchema = Type.Union([
  Type.Object({
    name: Type.Literal("configure_pastry_bench"),
    ...PASTRY_BENCH_CONFIGURE_FIELDS,
  }),
  Type.Object({
    name: Type.Literal("prepare_pastry_bench"),
  }),
]);

const registerViewCommandSchema = Type.Union([
  Type.Object({
    name: Type.Literal("register_add_item"),
    menuEntryId: identifier,
    modifierOptionIds: Type.Optional(Type.Array(identifier, { maxItems: 20 })),
    quantity: Type.Optional(Type.Integer({ minimum: 1, maximum: 99 })),
  }),
  Type.Object({
    name: Type.Literal("register_update_line"),
    lineKey: identifier,
    quantity: Type.Integer({ minimum: 1, maximum: 99 }),
  }),
  Type.Object({
    name: Type.Literal("register_remove_line"),
    lineKey: identifier,
  }),
  Type.Object({
    name: Type.Literal("register_clear_basket"),
  }),
]);

const portalNavigationCommandSchema = Type.Object({
  name: Type.Literal("open_page"),
  page: literalUnion(PORTAL_OPEN_PAGES),
  /** The record to open on Products, Orders or Purchasing. */
  recordId: Type.Optional(identifier),
  /** The tab to open, by its name in `PORTAL_PAGE_TABS`. */
  tab: Type.Optional(surfaceName),
  /**
   * The words for the search field of the page, or the name of one of its
   * filters. Empty words show everything again.
   */
  filter: Type.Optional(textLimit(Type.String({ maxLength: 120 }))),
  /** The person agreed to leave a page with changes that are not saved. */
  leaveUnsaved: Type.Optional(Type.Boolean()),
});

const screenReadCommandSchema = Type.Object({
  name: Type.Literal(SCREEN_READ_COMMAND),
});

const pageCommandBindingSchema = Type.Object({
  browserInstanceId: textLimit(Type.String({ minLength: 1, maxLength: 160 })),
  conversationId: textLimit(Type.String({ minLength: 1, maxLength: 160 })),
});

const pageCommandTargetSchema = Type.Object({
  surfaceSessionId: identifier,
  epoch: NonNegativeInteger,
});

const surfacePageCommandSchema = Type.Union([
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(COSTS_SURFACE),
    /** The browser and chat of the request, which alone receive the command. */
    binding: pageCommandBindingSchema,
    /** The page instance of the observation that the request carried. */
    target: pageCommandTargetSchema,
    command: costsViewCommandSchema,
    /** The name that the label on the page shows, such as the agent's name. */
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(KITCHEN_SURFACE),
    /** The browser and chat of the request, which alone receive the command. */
    binding: pageCommandBindingSchema,
    /** The page instance of the observation that the request carried. */
    target: pageCommandTargetSchema,
    command: pastryBenchViewCommandSchema,
    /** The name that the label on the page shows, such as the agent's name. */
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(REGISTER_SURFACE),
    binding: pageCommandBindingSchema,
    target: pageCommandTargetSchema,
    command: registerViewCommandSchema,
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(SCREEN_SURFACE),
    binding: pageCommandBindingSchema,
    target: pageCommandTargetSchema,
    command: screenReadCommandSchema,
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(PORTAL_SURFACE),
    binding: pageCommandBindingSchema,
    command: portalNavigationCommandSchema,
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
]);

export type CostsViewCommand = Static<typeof costsViewCommandSchema>;
export type PastryBenchViewCommand = Static<
  typeof pastryBenchViewCommandSchema
>;
export type RegisterViewCommand = Static<typeof registerViewCommandSchema>;
export type PortalNavigationCommand = Static<
  typeof portalNavigationCommandSchema
>;
export type ScreenReadCommand = Static<typeof screenReadCommandSchema>;
export type PageViewCommand =
  | ScreenReadCommand
  | CostsViewCommand
  | PastryBenchViewCommand
  | RegisterViewCommand
  | PortalNavigationCommand;
export type SurfacePageCommandV1 = Static<typeof surfacePageCommandSchema>;

const decodeSurfacePageCommand = recordParser(surfacePageCommandSchema);

export function parseSurfacePageCommand(
  raw: unknown,
): SurfacePageCommandV1 | null {
  const decoded = decodeSurfacePageCommand(raw);
  return decoded.ok ? decoded.value : null;
}

export function pageViewCommandSurface(
  command: PageViewCommand,
):
  | typeof COSTS_SURFACE
  | typeof KITCHEN_SURFACE
  | typeof REGISTER_SURFACE
  | typeof SCREEN_SURFACE
  | typeof PORTAL_SURFACE {
  switch (command.name) {
    case "read_screen":
      return SCREEN_SURFACE;
    case "open_page":
      return PORTAL_SURFACE;
    case "open_tab":
    case "filter_category":
    case "select_product":
      return COSTS_SURFACE;
    case "configure_pastry_bench":
    case "prepare_pastry_bench":
      return KITCHEN_SURFACE;
    case "register_add_item":
    case "register_update_line":
    case "register_remove_line":
    case "register_clear_basket":
      return REGISTER_SURFACE;
  }
}

/**
 * The element that a command acts on, as the page marks it with
 * `data-surface-target`. The label overlay draws the agent's label there.
 */
export function surfaceCommandTarget(
  command: Exclude<PageViewCommand, ScreenReadCommand>,
): string {
  switch (command.name) {
    // The navigation entry of the page that the agent opened.
    case "open_page":
      return `nav:${command.page}`;
    case "open_tab":
      return `tab:${command.tab}`;
    case "filter_category":
      return `category:${command.category}`;
    case "select_product":
      return `row:${command.productId}`;
    case "configure_pastry_bench":
      return command.cameraPreset !== undefined &&
        command.pieType === undefined &&
        command.targetThicknessMm === undefined &&
        command.crimpForceN === undefined &&
        command.faultCheck === undefined
        ? `pastry-bench:camera:${command.cameraPreset}`
        : "pastry-bench:controls";
    case "prepare_pastry_bench":
      return "pastry-bench:prepare";
    case "register_add_item":
      return `register:item:${command.menuEntryId}`;
    case "register_update_line":
    case "register_remove_line":
      return `register:line:${command.lineKey}`;
    case "register_clear_basket":
      return "register:basket";
  }
}
