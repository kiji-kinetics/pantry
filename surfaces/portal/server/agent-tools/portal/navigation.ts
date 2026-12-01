import { Type } from "typebox";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  PORTAL_OPEN_PAGES,
  PORTAL_PAGE_LABELS,
  PORTAL_RECORD_PAGES,
  PORTAL_SURFACE,
  isPortalRecordPage,
  type PortalNavigationCommand,
} from "@kiji-kinetics/control-api";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import type { PageViewExecute } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import {
  bakerySurfaceToolSucceeded,
  readBakerySurfaceReceiptId,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/bakery/surface-result";

/** What a turn gives to the navigation of the Portal frame. */
export type PortalToolServices = {
  /** Runs the command in the browser of the chat, as other page commands. */
  readonly executePortalNavigation?: PageViewExecute;
};

const definePortalTool = defineToolFamily<PortalToolServices>()("portal");

const PAGE_LIST = PORTAL_OPEN_PAGES.map(
  (page) => `${page} (${PORTAL_PAGE_LABELS[page]})`,
).join(", ");

/**
 * The agent opens a Portal page beside the chat, as the person's click on
 * the navigation does. It saves nothing. The page checks the person's own
 * access, and the result is what the page shows.
 */
export const portalOpenPage = definePortalTool({
  name: "portal_open_page",
  description:
    "Open a Portal page beside the chat on the person's screen, as their own click on the navigation does. " +
    "Use it when the person asks to go to, open, show or switch to a page. " +
    `Pages: ${PAGE_LIST}. ` +
    `On ${PORTAL_RECORD_PAGES.join(", ")}, give recordId to open one record, with an id that a tool or the page gave. ` +
    "It saves nothing and the chat stays open. The result holds the page that the person now sees. " +
    "The page shows only what the person may see; it grants no access.",
  input: Type.Object(
    {
      page: Type.Union(PORTAL_OPEN_PAGES.map((page) => Type.Literal(page))),
      recordId: Type.Optional(
        textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      ),
    },
    { additionalProperties: false },
  ),
  decode: (input): PortalNavigationCommand => {
    if (input.recordId === undefined)
      return { name: "open_page", page: input.page };
    if (!isPortalRecordPage(input.page))
      throw new ProposalArgumentError(
        `recordId works only on ${PORTAL_RECORD_PAGES.join(", ")}.`,
      );
    return { name: "open_page", page: input.page, recordId: input.recordId };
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
  readReceipt: readBakerySurfaceReceiptId,
  succeeded: bakerySurfaceToolSucceeded,
});
