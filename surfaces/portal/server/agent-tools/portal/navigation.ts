import { Type } from "typebox";
import { textLimit, literalUnion } from "@kiji-kinetics/contract-schema";
import {
  PORTAL_OPEN_PAGES,
  PORTAL_PAGE_LABELS,
  PORTAL_RECORD_PAGES,
  PORTAL_PAGE_TABS,
  PORTAL_SURFACE,
  isPortalRecordPage,
  type PortalNavigationCommand,
} from "@kiji-kinetics/control-api";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { pageAndTab } from "@kiji-kinetics/agent-tools/page-tab";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import type { PageViewExecute } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { BAKERY_SURFACE_RESULT } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/bakery/surface-result";

/** What a turn gives to the navigation of the Portal frame. */
export type PortalToolServices = {
  /** Runs the command in the browser of the chat, as other page commands. */
  readonly executePortalNavigation?: PageViewExecute;
};

const definePortalTool = defineToolFamily<PortalToolServices>()("portal");

const PAGE_LIST = PORTAL_OPEN_PAGES.map(
  (page) => `${page} (${PORTAL_PAGE_LABELS[page]})`,
).join(", ");

const TAB_LIST = Object.entries(PORTAL_PAGE_TABS)
  .map(([page, tabs]) => `${page}: ${tabs.join(", ")}`)
  .join("; ");

/**
 * The agent opens a Portal page beside the chat, as the person's click on
 * the navigation does, on one of its tabs and with a filter. It saves
 * nothing. The page checks the person's own access, and the result is what
 * the page shows.
 */
export const portalOpenPage = definePortalTool({
  name: "portal_open_page",
  description:
    "Open a Portal page beside the chat on the person's screen, as their own click on the navigation does. " +
    "Use it when the person asks to go to, open, show or switch to a page. " +
    `Pages: ${PAGE_LIST}. ` +
    `On ${PORTAL_RECORD_PAGES.join(", ")}, give recordId to open one record, with an id that a tool or the page gave. ` +
    "Give tab to open a tab of the page, and filter to fill its search field or to choose its filter; an empty filter shows everything again. " +
    `Tabs: ${TAB_LIST}. ` +
    "When the page on screen has changes that are not saved, the result says so and the screen does not move: ask the person, and set leaveUnsaved to true only after they agree to lose the changes. " +
    "It saves nothing and the chat stays open. The result holds the page that the person now sees. " +
    "The page shows only what the person may see; it grants no access.",
  input: Type.Object(
    {
      page: literalUnion(PORTAL_OPEN_PAGES),
      recordId: Type.Optional(
        textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      ),
      tab: Type.Optional(
        textLimit(Type.String({ minLength: 1, maxLength: 60 })),
      ),
      filter: Type.Optional(textLimit(Type.String({ maxLength: 120 }))),
      leaveUnsaved: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  ),
  decode: (input): PortalNavigationCommand => {
    const { recordId, leaveUnsaved } = input;
    const { page, tab } = pageAndTab(input.page, input.tab ?? null);
    const filter = input.filter?.trim();
    if (recordId !== undefined && !isPortalRecordPage(page))
      throw new ProposalArgumentError(
        `recordId works only on ${PORTAL_RECORD_PAGES.join(", ")}.`,
      );
    if (recordId !== undefined && (tab !== null || filter !== undefined))
      throw new ProposalArgumentError(
        "A record has no tab and no filter. Give recordId alone, or tab and filter without it.",
      );
    return {
      name: "open_page",
      page,
      ...(recordId === undefined ? {} : { recordId }),
      ...(tab === null ? {} : { tab }),
      ...(filter === undefined ? {} : { filter }),
      ...(leaveUnsaved === undefined ? {} : { leaveUnsaved }),
    };
  },
  effect: "surface",
  rerun: {
    kind: "any_caller",
    reason: "Opening the same page again shows the same page.",
  },
  modelOnly: true,
  selection: { kind: "surface", surface: PORTAL_SURFACE, command: "open_page" },
  unavailable: "Portal navigation needs a Portal chat with an open browser",
  handler: ({ executePortalNavigation }: Partial<PortalToolServices>) =>
    executePortalNavigation === undefined
      ? undefined
      : (command: PortalNavigationCommand, call: { readonly callId: string }) =>
          executePortalNavigation(command, call.callId),
  ...BAKERY_SURFACE_RESULT,
});
