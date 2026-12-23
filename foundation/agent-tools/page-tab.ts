import {
  portalPageHome,
  portalPageTabs,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { ProposalArgumentError } from "./errors";

/**
 * The page that opens for the name that the agent gave, and its tab. The page
 * refuses a tab that it does not have, and names the tabs that it has.
 */
export function pageAndTab<Page extends PortalPage>(
  name: Page,
  asked: string | null,
): ReturnType<typeof portalPageHome<Page>> {
  const { page, tab: homeTab } = portalPageHome(name);
  const tab = asked ?? homeTab;
  const tabs = portalPageTabs(page);
  if (tab !== null && !tabs.includes(tab))
    throw new ProposalArgumentError(
      tabs.length === 0
        ? `${page} has no tabs.`
        : `${page} has no tab ${tab}. Its tabs: ${tabs.join(", ")}.`,
    );
  return { page, tab };
}
