import type React from "react";
import type {
  OnboardingControlRole,
  OnboardingEnvironment,
  OrganisationOnboardingLifecycle,
} from "@kiji-kinetics/contracts";

/** The logo calls of the Logos dialog. */
export type LogoActions = Readonly<{
  set: (
    organisationId: string,
    workspaceId: string | null,
    file: File,
  ) => Promise<void>;
  remove: (organisationId: string, workspaceId: string | null) => Promise<void>;
}>;

export type OrganisationWorkspaceListItem = {
  readonly workspaceId: string;
  readonly workspaceHandle: string;
  readonly name: string;
  readonly createdAt: number;
  /** The SHA-256 of the workspace's logo, or null for the colour tile. */
  readonly logo: string | null;
};

export type OrganisationListItem = {
  readonly organisationId: string;
  readonly organisationHandle: string;
  readonly name: string;
  readonly role: OnboardingControlRole;
  readonly plan: string;
  readonly lifecycle: OrganisationOnboardingLifecycle["kind"];
  readonly configurationVersion: number;
  /** The SHA-256 of the organisation's logo, or null for the colour tile. */
  readonly organisationLogo: string | null;
  readonly workspaces: readonly OrganisationWorkspaceListItem[];
};

type WorkspaceSupportCase = {
  readonly organisationId: string;
  readonly environment: OnboardingEnvironment;
  readonly lifecycle: string;
  readonly configurationVersion: number;
  readonly projectionRevision: number;
};

/** The operator tools of a support admin on the Organisations page. */
export type WorkspaceSupportTools = {
  readonly busy: boolean;
  readonly error: string | null;
  readonly operatorCase: WorkspaceSupportCase | null;
  readonly inspect: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  readonly archive: () => Promise<void>;
};

export type OrganisationActions = {
  readonly rename: (
    organisation: OrganisationListItem,
    name: string,
  ) => Promise<void>;
  readonly archive: (organisation: OrganisationListItem) => Promise<void>;
  readonly restore: (organisation: OrganisationListItem) => Promise<void>;
  readonly delete: (organisation: OrganisationListItem) => Promise<void>;
  /** The logo calls; the control API when absent. A preview gives its own. */
  readonly logos?: LogoActions;
  /**
   * The archive of the books in the delete dialog (Plan 110 phase 4): the
   * Portal fills it with the Books part, so this area imports no Books file.
   * It calls `onReady(true)` when nothing of the books holds the delete.
   */
  readonly booksArchive?: (props: BooksArchiveSlotProps) => React.ReactNode;
};

export type BooksArchiveSlotProps = Readonly<{
  organisationId: string;
  archived: boolean;
  onReady: (ready: boolean) => void;
}>;

/** Where the account setup leads once the organisation is in the list. */
export type AccountSetupListing =
  | Readonly<{
      kind: "listed";
      organisationHandle: string;
      /** The first workspace, for the link to Settings › Jev. */
      workspaceHandle: string | null;
    }>
  | Readonly<{ kind: "missing" }>;

/** The last page that the person opened in one of their workspaces. */
export type ResumeLink = Readonly<{
  workspaceName: string;
  pageName: string;
  href: string;
  /** When the person opened it. */
  at: number;
}>;

/**
 * How the Organisations page reads its rows: the first read when it opens,
 * or a refresh after a change on the page.
 */
export type OrganisationsLoad = "initial" | "refresh";

/** The demo shop, which a link loads in the tab. */
export type ExampleShop = Readonly<{ name: string; href: string }>;
