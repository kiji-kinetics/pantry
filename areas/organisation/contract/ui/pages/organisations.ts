import type React from "react";
import type {
  OnboardingControlRole,
  OnboardingEnvironment,
  OrganisationOnboardingLifecycle,
} from "@kiji-kinetics/contracts";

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
  readonly logos?: LogoActions;
  readonly booksArchive?: (props: BooksArchiveSlotProps) => React.ReactNode;
};

export type BooksArchiveSlotProps = Readonly<{
  organisationId: string;
  archived: boolean;
  onReady: (ready: boolean) => void;
}>;

export type AccountSetupListing =
  | Readonly<{
      kind: "listed";
      organisationHandle: string;
      workspaceHandle: string | null;
    }>
  | Readonly<{ kind: "missing" }>;

export type ResumeLink = Readonly<{
  workspaceName: string;
  pageName: string;
  href: string;
  at: number;
}>;

export type OrganisationsLoad = "initial" | "refresh";

export type ExampleShop = Readonly<{ name: string; href: string }>;
