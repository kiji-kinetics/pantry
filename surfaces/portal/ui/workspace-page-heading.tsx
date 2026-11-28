import type React from "react";

import { PageHeader } from "@purin-labs/ui/page-components";
import { PageTabs } from "@purin-labs/ui/page-tabs";
import {
  workspacePageDescriptor,
  workspacePageHeader,
  type WorkspaceDetailPage,
} from "@purin-labs/ui/route";
import {
  NO_ATTENTION,
  useOpenPage,
  workspacePageTabs,
  type NavigationAttention,
} from "./workspace-navigation";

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
  const heading =
    props.heading ?? workspaceHeadingKind(props.page, props.resourceId);
  if (heading === "none") return null;
  const entry = workspacePageTabs(
    props.workspace,
    props.page,
    props.attention ?? NO_ATTENTION,
  );
  const tabs =
    entry === null ? null : (
      <PageTabs
        label={`${entry.entry} pages`}
        tabs={entry.tabs}
        open={openPage}
      />
    );
  if (heading === "tabs")
    return tabs === null ? null : (
      <div className="portal-heading-tabs">{tabs}</div>
    );
  const header = workspacePageHeader(
    workspacePageDescriptor(props.page),
    props.resourceId,
  );
  return (
    <PageHeader
      title={entry?.entry ?? header.title}
      description={header.description}
      tabs={tabs}
    />
  );
}
