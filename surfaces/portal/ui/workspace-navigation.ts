import { useLocation, useNavigate } from "react-router";

import type { ConsoleSidebarNavigationGroup } from "@purin-labs/ui/console-sidebar";
import { pageNavigation } from "@purin-labs/ui/page-address";
import { workspaceNavigationIcon } from "@purin-labs/ui/page-icons";
import type { PageTab } from "@purin-labs/ui/page-tabs";
import {
  WORKSPACE_NAVIGATION,
  workspaceNavigationEntry,
  workspacePageDescriptor,
  workspacePagePath,
  type WorkspaceDetailPage,
  type WorkspaceNavigationEntry,
} from "@purin-labs/ui/route";

type Attention = NonNullable<
  ConsoleSidebarNavigationGroup["items"][number]["attention"]
>;

/** What waits behind a page, shown on its sidebar entry and on its tab. */
export type NavigationAttention = Partial<
  Record<WorkspaceDetailPage, Attention>
>;

export const NO_ATTENTION: NavigationAttention = {};

type WorkspaceAddress = {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
};

/**
 * Opens a page of the workspace in place. A page link keeps the chat open:
 * the new page opens beside it.
 */
export function useOpenPage(chatOpen: boolean): (href: string) => void {
  const location = useLocation();
  const navigate = useNavigate();
  return (href) => {
    const target = pageNavigation(location, chatOpen, href);
    navigate(
      target.to,
      target.state === undefined ? {} : { state: target.state },
    );
  };
}

/**
 * The sidebar: one link for each entry, in two groups with no heading. An
 * entry is active while one of its pages is open.
 */
export function workspaceSidebarGroups(
  workspace: WorkspaceAddress,
  activePage: WorkspaceDetailPage | null,
  attention: NavigationAttention,
): readonly ConsoleSidebarNavigationGroup[] {
  const activeEntry =
    activePage === null ? null : workspaceNavigationEntry(activePage);
  return WORKSPACE_NAVIGATION.map((entries, index) => ({
    id: index === 0 ? "shop" : "workspace",
    label: index === 0 ? "Shop pages" : "Workspace pages",
    items: entries.map((entry) => ({
      id: entry.id,
      label: entry.label,
      to: workspacePagePath(
        workspace.organisationHandle,
        workspace.workspaceHandle,
        entry.pages[0],
      ),
      icon: workspaceNavigationIcon(entry.icon),
      status: entry === activeEntry ? "active" : "available",
      attention: entryAttention(entry, attention),
    })),
  }));
}

/** One count for the entry: everything that waits on its pages. */
function entryAttention(
  entry: WorkspaceNavigationEntry,
  attention: NavigationAttention,
): Attention | undefined {
  const waiting = entry.pages.flatMap((page) => attention[page] ?? []);
  const [first] = waiting;
  if (first === undefined) return undefined;
  if (waiting.length === 1) return first;
  return {
    count: waiting.reduce((sum, item) => sum + item.count, 0),
    label: waiting.map((item) => item.label).join(", "),
  };
}

/**
 * The tabs of the entry that holds the page. An entry with one page, and a
 * page outside the sidebar, have no tabs.
 */
export function workspacePageTabs(
  workspace: WorkspaceAddress,
  page: WorkspaceDetailPage,
  attention: NavigationAttention,
): { readonly entry: string; readonly tabs: readonly PageTab[] } | null {
  const entry = workspaceNavigationEntry(page);
  if (entry === null || entry.pages.length < 2) return null;
  return {
    entry: entry.label,
    tabs: entry.pages.map((tabPage) => ({
      id: tabPage,
      label: workspacePageDescriptor(tabPage).navigationLabel,
      href: workspacePagePath(
        workspace.organisationHandle,
        workspace.workspaceHandle,
        tabPage,
      ),
      current: tabPage === page,
      attention: attention[tabPage],
    })),
  };
}
