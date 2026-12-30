import { Type, type Static } from "typebox";
import {
  literalUnion,
  recordParser,
  NonNegativeInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { KITCHEN_SURFACE, surfaceName } from "./surface-observation.ts";
import { COSTS_TABS, PORTAL_OPEN_PAGES } from "./portal-pages.ts";

export const COSTS_SURFACE = "costs";
export const REGISTER_SURFACE = "register";

export const PORTAL_SURFACE = "portal";

export const PORTAL_NAVIGATION_COMMANDS = ["open_page"] as const;

export const SCREEN_SURFACE = "screen";
export const SCREEN_READ_COMMAND = "read_screen";

export const COSTS_VIEW_COMMANDS = [
  "open_tab",
  "filter_category",
  "select_product",
] as const;

export const PASTRY_BENCH_VIEW_COMMANDS = [
  "configure_pastry_bench",
  "prepare_pastry_bench",
] as const;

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
  recordId: Type.Optional(identifier),
  tab: Type.Optional(surfaceName),
  filter: Type.Optional(textLimit(Type.String({ maxLength: 120 }))),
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
    binding: pageCommandBindingSchema,
    target: pageCommandTargetSchema,
    command: costsViewCommandSchema,
    agentLabel: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  }),
  Type.Object({
    kind: Type.Literal("page_command"),
    schemaVersion: Type.Literal(1),
    surface: Type.Literal(KITCHEN_SURFACE),
    binding: pageCommandBindingSchema,
    target: pageCommandTargetSchema,
    command: pastryBenchViewCommandSchema,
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

export function surfaceCommandTarget(
  command: Exclude<PageViewCommand, ScreenReadCommand>,
): string {
  switch (command.name) {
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
