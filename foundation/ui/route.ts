import type { FileContextProvider } from "@kiji-kinetics/contracts";
import { assertNever } from "@kiji-kinetics/std";
import {
  PORTAL_PAGE_LABELS,
  type PortalPage,
} from "@kiji-kinetics/control-api";

export type WorkspaceDetailPage = PortalPage;

/** The surface area of a page: where a chat or an agent action took place. */
export type WorkspaceNavigationGroupName =
  "commerce" | "cafe" | "kitchen" | "Workspace" | "Agents" | "Settings";

export type AccessSubview = "access" | "capabilities" | "data_flow";

/**
 * A second page of one record, below the address of the record: the packing
 * slip of an order. `page-names.ts` names each one in Japanese.
 */
export type ResourceView = "packing_slip";

type ResourceViewDescriptor = {
  readonly segment: string;
  readonly title: string;
  readonly description: string;
};

type WorkspacePageResource =
  | { readonly kind: "none" }
  | {
      readonly kind: "detail";
      readonly resource: "product" | "customer_order" | "supplier";
      readonly detailSegment: string;
      readonly title: string;
      readonly description: string;
      /** The second pages that a record of this kind has. */
      readonly views?: Readonly<Record<ResourceView, ResourceViewDescriptor>>;
    };

export type WorkspacePageDescriptor = {
  readonly page: WorkspaceDetailPage;
  readonly segment: string;
  readonly navigationLabel: string;
  readonly title: string;
  readonly description: string;
  /** The page shows its title alone. Search still reads the description. */
  readonly titleOnly?: true;
  readonly group: WorkspaceNavigationGroupName;
  readonly resource: WorkspacePageResource;
};

/** The id of each sidebar entry; `page-names.ts` names each one. */
export type NavigationEntryId =
  | "today"
  | "orders"
  | "register"
  | "hours"
  | "bakes"
  | "menus"
  | "products"
  | "ingredients"
  | "books"
  | "simulator"
  | "devices"
  | "inbox"
  | "agents"
  | "settings";

/** The id of each group of sidebar entries. */
export type NavigationSectionId = "today" | "pantry" | "gantry" | "workspace";

/**
 * One entry of the sidebar. An entry with several pages shows them as tabs
 * under the page title; the sidebar link opens the first page.
 */
export type WorkspaceNavigationEntry = {
  readonly id: NavigationEntryId;
  readonly label: string;
  /** The page whose icon stands for the entry. */
  readonly icon: WorkspaceDetailPage;
  readonly pages: readonly [WorkspaceDetailPage, ...WorkspaceDetailPage[]];
};

/**
 * One group of sidebar entries. Every group has a name; the sidebar shows the
 * name as a heading only when the group is `headed`. A group holds its
 * entries in sets, one set for each job; a thin line separates two sets.
 * A set of one entry between two lines reads as a stray row: a group with
 * more than one set gives each set two entries or more.
 */
type WorkspaceNavigationSection = {
  readonly id: NavigationSectionId;
  readonly label: string;
  readonly headed: boolean;
  readonly sets: readonly (readonly WorkspaceNavigationEntry[])[];
};

const WORKSPACE_PAGE_DESCRIPTORS: Record<
  WorkspaceDetailPage,
  WorkspacePageDescriptor
> = {
  overview: {
    page: "overview",
    segment: "",
    navigationLabel: PORTAL_PAGE_LABELS.overview,
    title: "Today",
    description: "See what needs you today, and how the shop does.",
    titleOnly: true,
    group: "Workspace",
    resource: { kind: "none" },
  },
  chat: {
    page: "chat",
    segment: "chat",
    navigationLabel: PORTAL_PAGE_LABELS.chat,
    title: "Chat",
    description: "Talk to your connected AI and connect the apps you need.",
    group: "Workspace",
    resource: { kind: "none" },
  },
  inbox: {
    page: "inbox",
    segment: "inbox",
    navigationLabel: PORTAL_PAGE_LABELS.inbox,
    title: "Inbox",
    description: "Read your connected mail in the workspace.",
    group: "Workspace",
    resource: { kind: "none" },
  },
  checkout: {
    page: "checkout",
    segment: "checkout",
    navigationLabel: PORTAL_PAGE_LABELS.checkout,
    title: "Checkout",
    description: "How do customers buy from this storefront?",
    group: "commerce",
    resource: { kind: "none" },
  },
  products: {
    page: "products",
    segment: "products",
    navigationLabel: PORTAL_PAGE_LABELS.products,
    title: "Products",
    description:
      "Manage products for sale online and review finished-product availability.",
    titleOnly: true,
    group: "commerce",
    resource: {
      kind: "detail",
      resource: "product",
      detailSegment: "products",
      title: "Product detail",
      description:
        "See this product's status, availability, sales channels, and recent changes.",
    },
  },
  menus: {
    page: "menus",
    segment: "menus",
    navigationLabel: PORTAL_PAGE_LABELS.menus,
    title: PORTAL_PAGE_LABELS.menus,
    description: "Build and review the menu for in-store service.",
    titleOnly: true,
    group: "cafe",
    resource: { kind: "none" },
  },
  "order-queue": {
    page: "order-queue",
    segment: "order-queue",
    navigationLabel: PORTAL_PAGE_LABELS["order-queue"],
    title: "Order queue",
    description: "Prepare open orders, mark them ready and hand them over.",
    titleOnly: true,
    group: "cafe",
    resource: { kind: "none" },
  },
  register: {
    page: "register",
    segment: "register",
    navigationLabel: PORTAL_PAGE_LABELS.register,
    title: "Register",
    description:
      "Ring up counter orders from the published menu and take cash or terminal payments.",
    titleOnly: true,
    group: "cafe",
    resource: { kind: "none" },
  },
  "shop-hours": {
    page: "shop-hours",
    segment: "shop-hours",
    navigationLabel: PORTAL_PAGE_LABELS["shop-hours"],
    title: "Hours & roster",
    description:
      "Set when the shop is open, with the holidays and other special days, and who works at which hours.",
    titleOnly: true,
    group: "cafe",
    resource: { kind: "none" },
  },
  terminals: {
    page: "terminals",
    segment: "terminals",
    navigationLabel: PORTAL_PAGE_LABELS.terminals,
    title: "Counters & payments",
    description: "Manage in-store payment terminals and card-present payments.",
    titleOnly: true,
    group: "cafe",
    resource: { kind: "none" },
  },
  recipes: {
    page: "recipes",
    segment: "recipes",
    navigationLabel: PORTAL_PAGE_LABELS.recipes,
    title: "Recipes",
    description:
      "Browse recipes, set ingredient quantities, and define each batch yield.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  costs: {
    page: "costs",
    segment: "costs",
    navigationLabel: PORTAL_PAGE_LABELS.costs,
    title: "Costs & margins",
    description:
      "Model daily production batches, supplier pack prices, waste, and net product margins.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  inventory: {
    page: "inventory",
    segment: "inventory",
    navigationLabel: PORTAL_PAGE_LABELS.inventory,
    title: "Stock levels",
    description:
      "See which ingredients and supplies are available, running low or need replenishing.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  discounts: {
    page: "discounts",
    segment: "discounts",
    navigationLabel: PORTAL_PAGE_LABELS.discounts,
    title: "Discounts",
    description:
      "Codes that customers enter, and offers that apply by themselves.",
    group: "commerce",
    resource: { kind: "none" },
  },
  payouts: {
    page: "payouts",
    segment: "payouts",
    navigationLabel: PORTAL_PAGE_LABELS.payouts,
    title: "Payouts",
    description: "When your card sales reach the bank.",
    group: "commerce",
    resource: { kind: "none" },
  },
  books: {
    page: "books",
    segment: "books",
    navigationLabel: PORTAL_PAGE_LABELS.books,
    title: "Books",
    description:
      "The books of the shop: each month with its trial balance, its entries and the ledger of each account.",
    titleOnly: true,
    group: "commerce",
    resource: { kind: "none" },
  },
  payments: {
    page: "payments",
    segment: "payments",
    navigationLabel: PORTAL_PAGE_LABELS.payments,
    title: "Payments",
    description: "Card payments, and whether a declined buyer paid later.",
    group: "commerce",
    resource: { kind: "none" },
  },
  orders: {
    page: "orders",
    segment: "orders",
    navigationLabel: PORTAL_PAGE_LABELS.orders,
    title: "Orders",
    description:
      "Track payment, fulfillment, and problems for customer orders.",
    titleOnly: true,
    group: "commerce",
    resource: {
      kind: "detail",
      resource: "customer_order",
      detailSegment: "orders",
      title: "Order detail",
      description:
        "See this order's status, payment, fulfillment, and recent changes.",
      views: {
        packing_slip: {
          segment: "packing-slip",
          title: "Packing slip",
          description:
            "Print what goes into the box of this order, and the card of a gift.",
        },
      },
    },
  },
  suppliers: {
    page: "suppliers",
    segment: "suppliers",
    navigationLabel: PORTAL_PAGE_LABELS.suppliers,
    title: "Purchasing",
    description:
      "Manage suppliers, supplied items, and purchasing work for low stock.",
    titleOnly: true,
    group: "kitchen",
    resource: {
      kind: "detail",
      resource: "supplier",
      detailSegment: "suppliers",
      title: "Supplier detail",
      description:
        "See contacts, purchasing terms, supplied items, and current replenishment work.",
    },
  },
  "production-requests": {
    page: "production-requests",
    segment: "production-requests",
    navigationLabel: PORTAL_PAGE_LABELS["production-requests"],
    title: "Production requests",
    description:
      "Accept and schedule product demand and review confirmed output.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  "workflow-simulator": {
    page: "workflow-simulator",
    segment: "workflow-simulator",
    navigationLabel: PORTAL_PAGE_LABELS["workflow-simulator"],
    title: "Simulator",
    description:
      "Replay a bakery shift, inspect resource queues, and compare an oven outage.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  devices: {
    page: "devices",
    segment: "devices",
    navigationLabel: PORTAL_PAGE_LABELS.devices,
    title: "Devices",
    description: "See each device in the shop and which ones need attention.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  bakes: {
    page: "bakes",
    segment: "bakes",
    navigationLabel: PORTAL_PAGE_LABELS.bakes,
    title: "Bakes",
    description:
      "See how many pieces to bake and record each bake. Set the counter stock level of each fresh product, and decide the bake proposals.",
    titleOnly: true,
    group: "kitchen",
    resource: { kind: "none" },
  },
  agents: {
    page: "agents",
    segment: "agents",
    navigationLabel: PORTAL_PAGE_LABELS.agents,
    title: "Agents",
    description:
      "Delegate café work. Choose when agents run and which actions need your approval.",
    group: "Agents",
    resource: { kind: "none" },
  },
  integrations: {
    page: "integrations",
    segment: "integrations",
    navigationLabel: PORTAL_PAGE_LABELS.integrations,
    title: "Integrations",
    description: "Connect the apps your shop uses.",
    group: "Settings",
    resource: { kind: "none" },
  },
  vault: {
    page: "vault",
    segment: "vault",
    navigationLabel: PORTAL_PAGE_LABELS.vault,
    title: "Vault",
    description:
      "Logins and contact info for agents. Agents never see a saved password.",
    group: "Settings",
    resource: { kind: "none" },
  },
  jev: {
    page: "jev",
    segment: "jev",
    navigationLabel: PORTAL_PAGE_LABELS.jev,
    title: "Jev",
    description:
      "Choose which Kiji Pantry features may send data to TypeSafe Jev.",
    group: "Settings",
    resource: { kind: "none" },
  },
  billing: {
    page: "billing",
    segment: "billing",
    navigationLabel: PORTAL_PAGE_LABELS.billing,
    title: "Billing",
    description:
      "See the balance and the use of Kiji AI, the plan, the payment and the Jev use.",
    titleOnly: true,
    group: "Settings",
    resource: { kind: "none" },
  },
  brain: {
    page: "brain",
    segment: "brain",
    navigationLabel: PORTAL_PAGE_LABELS.brain,
    title: "Brain",
    description:
      "Review what the agents have learned and decide what they may use.",
    group: "Agents",
    resource: { kind: "none" },
  },
  knowledge: {
    page: "knowledge",
    segment: "knowledge",
    navigationLabel: PORTAL_PAGE_LABELS.knowledge,
    title: "Knowledge",
    description:
      "Review what the agents have learned and decide what they may use.",
    group: "Agents",
    resource: { kind: "none" },
  },
  activity: {
    page: "activity",
    segment: "activity",
    navigationLabel: PORTAL_PAGE_LABELS.activity,
    title: "Activity",
    description: "See what the agents did in each case, step by step.",
    group: "Agents",
    resource: { kind: "none" },
  },
  tests: {
    page: "tests",
    segment: "tests",
    navigationLabel: PORTAL_PAGE_LABELS.tests,
    title: "Tests",
    description: "Check that the agents still give the right answers.",
    group: "Agents",
    resource: { kind: "none" },
  },
  access: {
    page: "access",
    segment: "access",
    navigationLabel: PORTAL_PAGE_LABELS.access,
    title: "Access and data flow",
    description:
      "Choose who can use your connected data and where it can be shared.",
    group: "Settings",
    resource: { kind: "none" },
  },
  settings: {
    page: "settings",
    segment: "settings",
    navigationLabel: PORTAL_PAGE_LABELS.settings,
    title: "Workspace settings",
    description: "Manage members, roles, and workspace access.",
    titleOnly: true,
    group: "Settings",
    resource: { kind: "none" },
  },
};

/**
 * Retired pages (Online overview, Content studio, Operations); their old links
 * open Today.
 */
const RETIRED_PAGE_SEGMENTS: readonly string[] = [
  "commerce",
  "content",
  "operations",
];

/** Renamed pages; their old links open the page under its new name. */
const RENAMED_PAGE_SEGMENTS: ReadonlyMap<string, WorkspaceDetailPage> = new Map(
  [["takings", "payouts"]],
);

const WORKSPACE_PAGE_DESCRIPTOR_LIST = Object.values(
  WORKSPACE_PAGE_DESCRIPTORS,
);
export const WORKSPACE_PAGE_ROUTES: readonly WorkspacePageDescriptor[] =
  WORKSPACE_PAGE_DESCRIPTOR_LIST;
const WORKSPACE_ROUTE_PATTERN = buildWorkspaceRoutePattern(
  WORKSPACE_PAGE_DESCRIPTOR_LIST,
);

/**
 * The sidebar: Today, the pages of the shop under "Pantry", the simulation
 * and the devices under "Gantry", then the pages around them. "Pantry" has
 * two sets: the work of the day (what people order and what the shop still
 * makes), then what the shop sells and what it buys (the menu, the products,
 * and the ingredients with their purchasing). Every page of the
 * Portal that a person opens from the sidebar is in one entry. The `group`
 * of a page descriptor is its surface area, not its entry.
 */
export const WORKSPACE_NAVIGATION: readonly WorkspaceNavigationSection[] = [
  {
    id: "today",
    label: "Today",
    headed: false,
    sets: [
      [{ id: "today", label: "Today", icon: "overview", pages: ["overview"] }],
    ],
  },
  {
    id: "pantry",
    label: "Pantry",
    headed: true,
    sets: [
      [
        {
          id: "orders",
          label: "Orders",
          icon: "orders",
          pages: ["orders", "order-queue", "payments", "payouts"],
        },
        {
          id: "register",
          label: "Register",
          icon: "register",
          pages: ["register"],
        },
        {
          id: "hours",
          label: "Hours & roster",
          icon: "shop-hours",
          pages: ["shop-hours"],
        },
        // A production request asks for a batch of a product, so it sits
        // with the bakes: both are what the shop makes.
        {
          id: "bakes",
          label: "Bakes",
          icon: "bakes",
          pages: ["bakes", "production-requests"],
        },
      ],
      [
        {
          id: "menus",
          label: PORTAL_PAGE_LABELS.menus,
          icon: "menus",
          pages: ["menus"],
        },
        {
          id: "products",
          label: "Products",
          icon: "products",
          pages: ["products", "recipes", "costs", "discounts"],
        },
        // What the shop buys: the stock of each ingredient and supply, and
        // its purchasing. The stock of a product is on Products and Bakes.
        {
          id: "ingredients",
          label: "Ingredients",
          icon: "inventory",
          pages: ["inventory", "suppliers"],
        },
        // The money of what the shop sells and buys, as the accountant
        // reads it (Plan 110). Only an admin and the owner open it.
        {
          id: "books",
          label: "Books",
          icon: "books",
          pages: ["books"],
        },
      ],
    ],
  },
  {
    id: "gantry",
    label: "Gantry",
    headed: true,
    sets: [
      [
        {
          id: "simulator",
          label: "Simulator",
          icon: "workflow-simulator",
          pages: ["workflow-simulator"],
        },
        {
          id: "devices",
          label: "Devices",
          icon: "devices",
          pages: ["devices"],
        },
      ],
    ],
  },
  {
    id: "workspace",
    label: "Workspace",
    headed: false,
    sets: [
      [
        { id: "inbox", label: "Inbox", icon: "inbox", pages: ["inbox"] },
        {
          id: "agents",
          label: "Agents",
          icon: "agents",
          pages: ["agents", "knowledge"],
        },
        {
          id: "settings",
          label: "Settings",
          icon: "settings",
          pages: [
            "integrations",
            "checkout",
            "terminals",
            "vault",
            "jev",
            "billing",
            "access",
            "settings",
          ],
        },
      ],
    ],
  },
];

/** Every sidebar entry, in the order of the sidebar. */
export const WORKSPACE_NAVIGATION_ENTRIES: readonly WorkspaceNavigationEntry[] =
  WORKSPACE_NAVIGATION.flatMap((section) => section.sets.flat());

/** The sidebar entry that holds a page; null for a page outside the sidebar. */
export function workspaceNavigationEntry(
  page: WorkspaceDetailPage,
): WorkspaceNavigationEntry | null {
  for (const entry of WORKSPACE_NAVIGATION_ENTRIES)
    if (entry.pages.includes(page)) return entry;
  return null;
}

export type PortalRoute =
  | { readonly kind: "organisation_list" }
  | { readonly kind: "organisation"; readonly organisationHandle: string }
  | {
      readonly kind: "not_found";
      readonly organisationHandle: string | null;
      readonly workspaceHandle: string | null;
    }
  | {
      readonly kind: "workspace";
      readonly organisationHandle: string;
      readonly workspaceHandle: string;
      readonly destination:
        | { readonly kind: "page"; readonly page: WorkspaceDetailPage }
        | {
            readonly kind: "access_subview";
            readonly page: "access";
            readonly subview: AccessSubview;
          }
        | {
            readonly kind: "resource";
            readonly page: "products" | "orders" | "suppliers";
            readonly resourceId: string;
            /** Null: the page of the record itself. */
            readonly view: ResourceView | null;
          };
    };

type DecodedRouteSegment =
  { readonly ok: true; readonly value: string } | { readonly ok: false };

export function workspacePageDescriptor(
  page: WorkspaceDetailPage,
): WorkspacePageDescriptor {
  return WORKSPACE_PAGE_DESCRIPTORS[page];
}

export function organisationPath(organisationHandle: string): string {
  return `/portal/${encodeURIComponent(organisationHandle)}`;
}

/**
 * The id of the Approvals and activity section on Home. A Home link to it
 * carries it as the address hash, and the section scrolls into view.
 */
export const OPERATIONS_SECTION_ID = "operations-title";

export function workspacePagePath(
  organisationHandle: string,
  workspaceHandle: string,
  page: WorkspaceDetailPage,
): string {
  const base = `${organisationPath(organisationHandle)}/${encodeURIComponent(workspaceHandle)}`;
  const segment = workspacePageDescriptor(page).segment;
  return segment.length === 0 ? base : `${base}/${segment}`;
}

export function workspaceAccessSubviewPath(
  organisationHandle: string,
  workspaceHandle: string,
  subview: AccessSubview,
): string {
  const base = workspacePagePath(organisationHandle, workspaceHandle, "access");
  switch (subview) {
    case "access":
      return base;
    case "capabilities":
      return `${base}/capabilities`;
    case "data_flow":
      return `${base}/data-flow`;
    default:
      return assertNever(subview, "Unhandled portal route value");
  }
}

export function workspaceResourcePath(
  organisationHandle: string,
  workspaceHandle: string,
  resource: "product" | "customer_order" | "supplier",
  resourceId: string,
  view: ResourceView | null = null,
): string {
  const page =
    resource === "product"
      ? "products"
      : resource === "customer_order"
        ? "orders"
        : "suppliers";
  const descriptor = workspacePageDescriptor(page);
  if (descriptor.resource.kind !== "detail") {
    return `${workspacePagePath(organisationHandle, workspaceHandle, page)}/${encodeResourceRouteSegment(resourceId)}`;
  }
  const record = `${organisationPath(organisationHandle)}/${encodeURIComponent(workspaceHandle)}/${descriptor.resource.detailSegment}/${encodeResourceRouteSegment(resourceId)}`;
  const segment =
    view === null ? undefined : descriptor.resource.views?.[view].segment;
  return segment === undefined ? record : `${record}/${segment}`;
}

/** The second page of a record that a path segment names, or undefined. */
function resourceViewOfSegment(
  descriptor: WorkspacePageDescriptor,
  segment: string,
): ResourceView | undefined {
  if (descriptor.resource.kind !== "detail") return undefined;
  const views = descriptor.resource.views;
  if (views === undefined) return undefined;
  for (const [view, described] of Object.entries(views))
    if (described.segment === segment) return view as ResourceView;
  return undefined;
}

/** The current path of a renamed page, or null when the path is current. */
export function renamedPagePath(pathname: string): string | null {
  const match = WORKSPACE_ROUTE_PATTERN.exec(pathname);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  if (match[3] === undefined || match[4] !== undefined) return null;
  const page = RENAMED_PAGE_SEGMENTS.get(match[3]);
  if (page === undefined) return null;
  return `/portal/${match[1]}/${match[2]}/${workspacePageDescriptor(page).segment}`;
}

export function readPortalRoute(pathname: string): PortalRoute {
  if (
    pathname === "/" ||
    pathname === "/sign-in" ||
    pathname === "/sign-in/" ||
    pathname === "/portal" ||
    pathname === "/portal/"
  ) {
    return { kind: "organisation_list" };
  }
  const match = WORKSPACE_ROUTE_PATTERN.exec(pathname);
  if (match?.[1] === undefined) {
    return routeNotFound(pathname);
  }
  const organisationHandle = decodeHandle(match[1]);
  if (!organisationHandle.ok) {
    return {
      kind: "not_found",
      organisationHandle: null,
      workspaceHandle: null,
    };
  }
  if (match[2] === undefined) {
    return {
      kind: "organisation",
      organisationHandle: organisationHandle.value,
    };
  }
  const workspaceHandle = decodeHandle(match[2]);
  if (!workspaceHandle.ok) {
    return {
      kind: "not_found",
      organisationHandle: organisationHandle.value,
      workspaceHandle: null,
    };
  }
  const page = parseWorkspaceDetailPage(match[3]);
  if (page === null) {
    return {
      kind: "not_found",
      organisationHandle: organisationHandle.value,
      workspaceHandle: workspaceHandle.value,
    };
  }
  const descriptor = workspacePageDescriptor(page);
  switch (descriptor.resource.kind) {
    case "detail":
      if (
        descriptor.segment !== descriptor.resource.detailSegment &&
        match[3] === descriptor.resource.detailSegment &&
        match[4] === undefined
      ) {
        return {
          kind: "not_found",
          organisationHandle: organisationHandle.value,
          workspaceHandle: workspaceHandle.value,
        };
      }
      if (
        match[4] !== undefined &&
        match[3] !== descriptor.resource.detailSegment
      ) {
        return {
          kind: "not_found",
          organisationHandle: organisationHandle.value,
          workspaceHandle: workspaceHandle.value,
        };
      }
      return readResourceRoute(
        descriptor.resource.resource,
        organisationHandle.value,
        workspaceHandle.value,
        match[4],
        match[5] === undefined
          ? null
          : resourceViewOfSegment(descriptor, match[5]),
      );
    case "none":
      if (match[5] !== undefined) {
        return {
          kind: "not_found",
          organisationHandle: organisationHandle.value,
          workspaceHandle: workspaceHandle.value,
        };
      }
      if (page === "access") {
        return readAccessSubviewRoute(
          organisationHandle.value,
          workspaceHandle.value,
          match[4],
        );
      }
      return match[4] === undefined
        ? {
            kind: "workspace",
            organisationHandle: organisationHandle.value,
            workspaceHandle: workspaceHandle.value,
            destination: { kind: "page", page },
          }
        : {
            kind: "not_found",
            organisationHandle: organisationHandle.value,
            workspaceHandle: workspaceHandle.value,
          };
    default:
      return assertNever(descriptor.resource, "Unhandled portal route value");
  }
}

function readAccessSubviewRoute(
  organisationHandle: string,
  workspaceHandle: string,
  segment: string | undefined,
): PortalRoute {
  const subview: AccessSubview | null =
    segment === undefined
      ? "access"
      : segment === "capabilities"
        ? "capabilities"
        : segment === "data-flow"
          ? "data_flow"
          : null;
  return subview === null
    ? { kind: "not_found", organisationHandle, workspaceHandle }
    : {
        kind: "workspace",
        organisationHandle,
        workspaceHandle,
        destination: { kind: "access_subview", page: "access", subview },
      };
}

function encodeResourceRouteSegment(resourceId: string): string {
  return encodeURIComponent(encodeURIComponent(resourceId));
}

function readResourceRoute(
  resource: "product" | "customer_order" | "supplier",
  organisationHandle: string,
  workspaceHandle: string,
  rawResourceId: string | undefined,
  /** Undefined: the path names a second page that the record does not have. */
  view: ResourceView | null | undefined,
): PortalRoute {
  if (view === undefined) {
    return { kind: "not_found", organisationHandle, workspaceHandle };
  }
  if (rawResourceId === undefined) {
    return {
      kind: "workspace",
      organisationHandle,
      workspaceHandle,
      destination: {
        kind: "page",
        page:
          resource === "product"
            ? "products"
            : resource === "customer_order"
              ? "orders"
              : "suppliers",
      },
    };
  }
  const resourceId = decodeResourceRouteSegment(rawResourceId);
  if (!resourceId.ok) {
    return { kind: "not_found", organisationHandle, workspaceHandle };
  }
  return {
    kind: "workspace",
    organisationHandle,
    workspaceHandle,
    destination: {
      kind: "resource",
      page:
        resource === "product"
          ? "products"
          : resource === "customer_order"
            ? "orders"
            : "suppliers",
      resourceId: resourceId.value,
      view,
    },
  };
}

function routeNotFound(pathname: string): PortalRoute {
  const prefix = /^\/portal(?:\/([^/]+))?(?:\/([^/]+))?/u.exec(pathname);
  const organisationHandle = decodeOptionalHandle(prefix?.[1]);
  const workspaceHandle = decodeOptionalHandle(prefix?.[2]);
  return { kind: "not_found", organisationHandle, workspaceHandle };
}

function decodeOptionalHandle(segment: string | undefined): string | null {
  if (segment === undefined) return null;
  const decoded = decodeHandle(segment);
  return decoded.ok ? decoded.value : null;
}

function decodeHandle(segment: string): DecodedRouteSegment {
  const decoded = decodeRouteSegment(segment);
  if (
    !decoded.ok ||
    decoded.value.length > 63 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(decoded.value)
  ) {
    return { ok: false };
  }
  return decoded;
}

function decodeResourceRouteSegment(segment: string): DecodedRouteSegment {
  const first = decodeRouteSegment(segment);
  return first.ok ? decodeRouteSegment(first.value) : first;
}

function decodeRouteSegment(segment: string): DecodedRouteSegment {
  try {
    return { ok: true, value: decodeURIComponent(segment) };
  } catch {
    return { ok: false };
  }
}

function parseWorkspaceDetailPage(
  raw: string | undefined,
): WorkspaceDetailPage | null {
  if (raw === undefined || RETIRED_PAGE_SEGMENTS.includes(raw))
    return "overview";
  const renamed = RENAMED_PAGE_SEGMENTS.get(raw);
  if (renamed !== undefined) return renamed;
  for (const descriptor of WORKSPACE_PAGE_DESCRIPTOR_LIST) {
    if (
      descriptor.segment === raw ||
      (descriptor.resource.kind === "detail" &&
        descriptor.resource.detailSegment === raw)
    ) {
      return descriptor.page;
    }
  }
  return null;
}

function buildWorkspaceRoutePattern(
  descriptors: readonly WorkspacePageDescriptor[],
): RegExp {
  const segments = descriptors
    .flatMap(routeSegments)
    .filter(nonEmptySegment)
    .filter(uniqueSegment)
    .concat(RETIRED_PAGE_SEGMENTS, [...RENAMED_PAGE_SEGMENTS.keys()])
    .map(escapeRegularExpression)
    .join("|");
  return new RegExp(
    `^/portal/([^/]+)(?:/([^/]+)(?:/(${segments})(?:/([^/]+)(?:/([^/]+))?)?)?)?/?$`,
    "u",
  );
}

function routeSegments(descriptor: WorkspacePageDescriptor): readonly string[] {
  return descriptor.resource.kind === "detail"
    ? [descriptor.segment, descriptor.resource.detailSegment]
    : [descriptor.segment];
}

function uniqueSegment(
  segment: string,
  index: number,
  values: readonly string[],
): boolean {
  return values.indexOf(segment) === index;
}

function nonEmptySegment(segment: string): boolean {
  return segment.length > 0;
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

export function initialFileAccessPath(
  organisationHandle: string,
  workspaceHandle: string,
  provider: FileContextProvider,
): string {
  const path = workspacePagePath(organisationHandle, workspaceHandle, "access");
  return `${path}?setup=files&provider=${provider}`;
}
