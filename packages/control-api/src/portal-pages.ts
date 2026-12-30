/**
 * Every page of a Portal workspace, by its key, with the label of its
 * navigation entry. The Portal routes and the agent's navigation tool read
 * this one list, so each new page is a page that the agent can open.
 */
export const PORTAL_PAGE_LABELS = {
  overview: "Today",
  chat: "Chat",
  inbox: "Inbox",
  checkout: "Checkout",
  products: "Products",
  discounts: "Discounts",
  menus: "Menu Designer",
  "order-queue": "Order queue",
  register: "Register",
  "shop-hours": "Hours & roster",
  terminals: "Counters & payments",
  recipes: "Recipes",
  costs: "Costs & margins",
  inventory: "Stock levels",
  payouts: "Payouts",
  payments: "Payments",
  books: "Books",
  orders: "Orders",
  suppliers: "Purchasing",
  "production-requests": "Production requests",
  "workflow-simulator": "Simulator",
  devices: "Devices",
  bakes: "Bakes",
  agents: "Agents",
  integrations: "Integrations",
  vault: "Vault",
  jev: "Jev",
  billing: "Billing",
  brain: "Brain",
  knowledge: "Knowledge",
  activity: "Activity",
  tests: "Tests",
  access: "Access and data flow",
  settings: "Workspace settings",
} as const;

export type PortalPage = keyof typeof PORTAL_PAGE_LABELS;

/** Operators can ask about these pages in their own private chat. */
const OPERATOR_CHAT_PAGES = [
  "register",
  "order-queue",
  "production-requests",
] as const satisfies readonly PortalPage[];
export type OperatorChatPage = (typeof OPERATOR_CHAT_PAGES)[number];

export function isOperatorChatPage(
  page: string | null | undefined,
): page is OperatorChatPage {
  return OPERATOR_CHAT_PAGES.some((allowed) => allowed === page);
}

/** The pages that the agent may open beside the chat: all but the chat. */
type PortalOpenPage = Exclude<PortalPage, "chat">;

export const PORTAL_OPEN_PAGES: readonly PortalOpenPage[] = (
  Object.keys(PORTAL_PAGE_LABELS) as PortalPage[]
).filter(isPortalOpenPage);

/** The pages whose record has an address of its own, such as one order. */
const ADDRESS_RECORD_PAGES = ["products", "orders", "suppliers"] as const;
/** The pages that open a record in place: the address stays. */
const PLACE_RECORD_PAGES = ["recipes", "devices"] as const;
export type AddressRecordPage = (typeof ADDRESS_RECORD_PAGES)[number];
export type PlaceRecordPage = (typeof PLACE_RECORD_PAGES)[number];

/** The pages that open one record by its id. */
export const PORTAL_RECORD_PAGES = [
  ...ADDRESS_RECORD_PAGES,
  ...PLACE_RECORD_PAGES,
] as const;
type PortalRecordPage = AddressRecordPage | PlaceRecordPage;

function isPortalOpenPage(page: PortalPage): page is PortalOpenPage {
  return page !== "chat";
}

export function isPortalRecordPage(page: string): page is PortalRecordPage {
  return (PORTAL_RECORD_PAGES as readonly string[]).includes(page);
}

export function isAddressRecordPage(page: string): page is AddressRecordPage {
  return (ADDRESS_RECORD_PAGES as readonly string[]).includes(page);
}

/**
 * The addresses that stay for old links: each one opens a page that holds its
 * content now, on one of its tabs.
 */
const PORTAL_MOVED_PAGES = {
  brain: { page: "knowledge", tab: "overview" },
  tests: { page: "knowledge", tab: "evals" },
  activity: { page: "agents", tab: "activity" },
} as const satisfies Partial<
  Record<PortalPage, { page: PortalOpenPage; tab: string }>
>;

/** The tabs of Costs & margins. The page checks them against its sheets. */
export const COSTS_TABS = [
  "supplies",
  "recipes",
  "margins",
  "weekly",
  "pricing",
  "actuals",
  "forecast",
] as const;

/**
 * The tabs of each page that has some, or the views that a person switches
 * between, first the one that opens. The page, the place on the screen
 * (`SurfacePlace.tab`), the agent's navigation and the reads of a page use
 * these names. A page that is not here has no tabs.
 */
export const PORTAL_PAGE_TABS = {
  inbox: ["inbox", "done", "all", "spam", "settings"],
  menus: ["boards", "all-menus", "items", "screens", "google-maps", "checkout"],
  "order-queue": ["list", "kitchen"],
  "shop-hours": ["week", "day"],
  costs: COSTS_TABS,
  inventory: ["list", "timeline"],
  books: [
    "journal",
    "accounts",
    "documents",
    "close",
    "assets",
    "year",
    "returns",
  ],
  orders: ["list", "timeline", "review"],
  suppliers: ["suppliers", "replenishment", "payouts"],
  bakes: ["today", "tomorrow", "week", "robots"],
  agents: ["agents", "activity", "schedules"],
  vault: ["all", "logins", "contacts", "api-keys"],
  knowledge: [
    "overview",
    "knowledge",
    "skills",
    "learning",
    "evals",
    "context",
  ],
  access: ["access", "capabilities", "data-flow"],
} as const satisfies Partial<
  Record<PortalPage, readonly [string, ...string[]]>
>;

/** The name of a tab of one page; `never` for a page with no tabs. */
export type PortalPageTab<Page extends PortalPage> =
  Page extends keyof typeof PORTAL_PAGE_TABS
    ? (typeof PORTAL_PAGE_TABS)[Page][number]
    : never;

/** The tabs of a page, or none. */
export function portalPageTabs(page: PortalPage): readonly string[] {
  return hasTabs(page) ? PORTAL_PAGE_TABS[page] : [];
}

function hasTabs(page: PortalPage): page is keyof typeof PORTAL_PAGE_TABS {
  return Object.hasOwn(PORTAL_PAGE_TABS, page);
}

type MovedPage = keyof typeof PORTAL_MOVED_PAGES;
/** A page with content of its own: all but the addresses for old links. */
export type PortalHomePage = Exclude<PortalPage, MovedPage>;

/** The page that opens for a name, and the tab that an old name stands for. */
export function portalPageHome<Page extends PortalPage>(
  page: Page,
): Readonly<{
  page:
    Exclude<Page, MovedPage> | (typeof PORTAL_MOVED_PAGES)[MovedPage]["page"];
  tab: string | null;
}> {
  return stayed(page)
    ? { page, tab: null }
    : PORTAL_MOVED_PAGES[page as MovedPage];
}

function stayed<Page extends PortalPage>(
  page: Page,
): page is Exclude<Page, MovedPage> {
  return !Object.hasOwn(PORTAL_MOVED_PAGES, page);
}
