import {
  portalPageHome,
  portalPageTabs,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { ProposalArgumentError } from "./errors";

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
