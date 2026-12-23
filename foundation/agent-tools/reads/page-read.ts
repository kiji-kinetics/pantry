import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  PORTAL_PAGE_LABELS,
  type PortalHomePage,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { oneOf } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import { pageAndTab } from "../page-tab";
import { defineReadToolIn } from "./reads";

/** The first request of each turn holds this tool (`isInitialHostToolName`). */
export const PAGE_READ_TOOL_NAME = "page_read";

const PAGES = Object.keys(PORTAL_PAGE_LABELS) as PortalPage[];

const pageReadInput = Type.Object(
  {
    page: oneOf(PAGES),
    record: Type.Union([
      textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      Type.Null(),
    ]),
    tab: Type.Union([
      textLimit(Type.String({ minLength: 1, maxLength: 60 })),
      Type.Null(),
    ]),
    filter: Type.Union([
      textLimit(Type.String({ minLength: 1, maxLength: 120 })),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

/** The place where the agent looks, on the page that opens for its name. */
export type PageReadRequest = Omit<Static<typeof pageReadInput>, "page"> &
  Readonly<{ page: PortalHomePage }>;

/**
 * Reads what a page of the Portal shows, on the server and with the rights of
 * the person. It needs no open browser, so it works from each page, in Slack
 * and by voice, and the screen of the person does not move.
 */
export const pageRead = defineReadToolIn({
  name: PAGE_READ_TOOL_NAME,
  description:
    "Read what a page of the Kiji Pantry Portal shows to the person who asks: the page on their screen (the request names its page, record, tab and filter), or any other page. " +
    "Use it before you say that you cannot see something. record, tab and filter are null when there is none; without a tab you read the tab that opens first. " +
    "answers holds the content of the page. tools names the tools that read the rest of the page: find one by its name with tool_search. If the search does not find it, this turn does not hold its permission: ask for that with request_permission, or say which permission is missing. It reads only, and the screen does not move.",
  input: pageReadInput,
  decode: (input): PageReadRequest => ({
    ...input,
    ...pageAndTab(input.page, input.tab),
  }),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.portalPagesRead,
  },
  unavailable: "The pages cannot be read here",
  handler: ({ readPage }) => readPage,
});
