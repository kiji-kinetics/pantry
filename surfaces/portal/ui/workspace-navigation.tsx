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

type Attention = NonNullable<
  ConsoleSidebarNavigationGroup["sets"][number][number]["attention"]
>;

export type NavigationAttention = Partial<
  Record<WorkspaceDetailPage, Attention>
>;

export const NO_ATTENTION: NavigationAttention = {};

type WorkspaceAddress = {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
};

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
        surfaceTarget: `nav:${entry === activeEntry && activePage !== null ? activePage : entry.pages[0]}`,
        attention: entryAttention(entry, attention),
      })),
    ),
  }));
}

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

export function WorkspacePageHeading(props: {
  readonly workspace: {
    readonly organisationHandle: string;
    readonly workspaceHandle: string;
  };
  readonly page: WorkspaceDetailPage;
  readonly resourceId: string | null;
  readonly chatOpen: boolean;
  readonly attention?: NavigationAttention;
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
