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
  menus: "Menus",
  "order-queue": "Order queue",
  register: "Register",
  "shop-hours": "Hours & roster",
  terminals: "Counters & payments",
  recipes: "Recipes",
  costs: "Costs & margins",
  inventory: "Ingredients & supplies",
  payouts: "Payouts",
  payments: "Payments",
  orders: "Orders",
  suppliers: "Purchasing",
  "production-requests": "Production requests",
  "workflow-simulator": "Simulator",
  devices: "Devices",
  bakes: "Bakes",
  agents: "Agents",
  integrations: "Integrations",
  vault: "Vault",
  "api-keys": "API keys",
  webhooks: "Webhooks",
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

/** The pages that the agent may open beside the chat: all but the chat. */
type PortalOpenPage = Exclude<PortalPage, "chat">;

export const PORTAL_OPEN_PAGES: readonly PortalOpenPage[] = (
  Object.keys(PORTAL_PAGE_LABELS) as PortalPage[]
).filter(isPortalOpenPage);

/** The pages that open one record, such as one order, by its id. */
export const PORTAL_RECORD_PAGES = ["products", "orders", "suppliers"] as const;
type PortalRecordPage = (typeof PORTAL_RECORD_PAGES)[number];

function isPortalOpenPage(page: PortalPage): page is PortalOpenPage {
  return page !== "chat";
}

export function isPortalRecordPage(page: string): page is PortalRecordPage {
  return (PORTAL_RECORD_PAGES as readonly string[]).includes(page);
}
