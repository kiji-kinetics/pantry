import type React from "react";
import { useLocation, useNavigate } from "react-router";

import type { ConsoleSidebarNavigationGroup } from "@kiji-kinetics/ui/console-sidebar";
import { PageTabs, type PageTab } from "@kiji-kinetics/ui/index";
import { pageNavigation } from "@kiji-kinetics/ui/page-address";
import { PageHeader } from "@kiji-kinetics/ui/page-components";
import { PageHeadingActionsHost } from "@kiji-kinetics/ui/page-heading-actions";
import { workspaceNavigationIcon } from "@kiji-kinetics/ui/page-icons";
import {
  WORKSPACE_NAVIGATION,
  workspaceNavigationEntry,
  workspacePageDescriptor,
  workspacePagePath,
  type WorkspaceDetailPage,
  type WorkspaceNavigationEntry,
} from "@kiji-kinetics/ui/route";
import {
  workspaceEntryLabel,
  workspacePageHeader,
  workspacePageText,
  workspaceSectionLabel,
} from "@kiji-kinetics/ui/page-names";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

const MESSAGES = defineMessages({
  en: { pagesOf: (entry: string) => `${entry} pages` },
  ja: { pagesOf: (entry) => `${entry}のページ` },
});

/*
 * What the frame takes from the sidebar entries of `route.ts`: the links of
 * the sidebar, the tabs of an entry, and the head of a page.
 */

type Attention = NonNullable<
  ConsoleSidebarNavigationGroup["sets"][number][number]["attention"]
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
 * The sidebar: one link for each entry, in the groups of `route.ts`. An
 * entry is active while one of its pages is open.
 */
export function workspaceSidebarGroups(
  workspace: WorkspaceAddress,
  activePage: WorkspaceDetailPage | null,
  attention: NavigationAttention,
  language: Language,
): readonly ConsoleSidebarNavigationGroup[] {
  const activeEntry =
    activePage === null ? null : workspaceNavigationEntry(activePage);
  return WORKSPACE_NAVIGATION.map((section) => ({
    id: section.id,
    label: workspaceSectionLabel(section, language),
    headed: section.headed,
    sets: section.sets.map((entries) =>
      entries.map((entry) => ({
        id: entry.id,
        label: workspaceEntryLabel(entry, language),
        to: workspacePagePath(
          workspace.organisationHandle,
          workspace.workspaceHandle,
          entry.pages[0],
        ),
        icon: workspaceNavigationIcon(entry.icon),
        status: entry === activeEntry ? "active" : "available",
        // The label of an agent's navigation shows on the entry of the page
        // that it opened (`surfaceCommandTarget`).
        surfaceTarget: `nav:${entry === activeEntry && activePage !== null ? activePage : entry.pages[0]}`,
        attention: entryAttention(entry, attention),
      })),
    ),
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
function workspacePageTabs(
  workspace: WorkspaceAddress,
  page: WorkspaceDetailPage,
  attention: NavigationAttention,
  language: Language,
): { readonly entry: string; readonly tabs: readonly PageTab[] } | null {
  const entry = workspaceNavigationEntry(page);
  if (entry === null || entry.pages.length < 2) return null;
  return {
    entry: workspaceEntryLabel(entry, language),
    tabs: entry.pages.map((tabPage) => ({
      id: tabPage,
      label: workspacePageText(tabPage, language).navigationLabel,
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

export type WorkspaceHeadingKind = "full" | "tabs" | "none";

/**
 * `full` is the title with the tabs of the entry. `tabs` is for Agents,
 * which draws its own title. `none` is for a page that heads itself: a
 * product, order or supplier record, and the Inbox.
 */
function workspaceHeadingKind(
  page: WorkspaceDetailPage,
  resourceId: string | null,
): WorkspaceHeadingKind {
  if (page === "inbox") return "none";
  if (
    resourceId !== null &&
    workspacePageDescriptor(page).resource.kind === "detail"
  )
    return "none";
  return page === "agents" ? "tabs" : "full";
}

/**
 * The head of a workspace page. A page of a sidebar entry with several pages
 * shows the name of the entry and the pages as tabs; any other page shows its
 * own title.
 */
export function WorkspacePageHeading(props: {
  readonly workspace: {
    readonly organisationHandle: string;
    readonly workspaceHandle: string;
  };
  readonly page: WorkspaceDetailPage;
  /** The record that the page shows, if it shows one. */
  readonly resourceId: string | null;
  readonly chatOpen: boolean;
  readonly attention?: NavigationAttention;
  /** In place of the kind that the page has, for a frame that heads itself. */
  readonly heading?: WorkspaceHeadingKind | undefined;
}): React.ReactNode {
  const openPage = useOpenPage(props.chatOpen);
  const language = useLanguage();
  const heading =
    props.heading ?? workspaceHeadingKind(props.page, props.resourceId);
  if (heading === "none") return null;
  const entry = workspacePageTabs(
    props.workspace,
    props.page,
    props.attention ?? NO_ATTENTION,
    language,
  );
  const tabs =
    entry === null ? null : (
      <PageTabs
        label={MESSAGES[language].pagesOf(entry.entry)}
        tabs={entry.tabs}
        open={openPage}
      />
    );
  if (heading === "tabs")
    return tabs === null ? null : (
      <div className="portal-heading-tabs">
        {tabs}
        <PageHeadingActionsHost />
      </div>
    );
  const header = workspacePageHeader(
    workspacePageDescriptor(props.page),
    props.resourceId,
    language,
  );
  return (
    <PageHeader
      title={entry?.entry ?? header.title}
      description={header.description}
      tabs={tabs}
    />
  );
}
