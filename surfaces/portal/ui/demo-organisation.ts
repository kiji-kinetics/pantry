import type { OrganisationListItem } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import type { Language } from "@kiji-kinetics/std/language";

export const DEMO_ORGANISATION_HANDLE = "demo-patisserie";
const DEMO_WORKSPACE_HANDLE = "shop";
export const DEMO_ROOT = `/portal/${DEMO_ORGANISATION_HANDLE}`;
export const DEMO_HOME = `${DEMO_ROOT}/${DEMO_WORKSPACE_HANDLE}`;

export function isDemoPage(pathname: string): boolean {
  return pathname === DEMO_ROOT || pathname.startsWith(`${DEMO_ROOT}/`);
}

const OPENED_AT = Date.parse("2026-04-01T00:00:00.000Z");
const WORKSPACE_NAMES: Readonly<Record<Language, string>> = {
  en: "Shop",
  ja: "店舗",
};

export function demoOrganisation(language: Language): OrganisationListItem {
  return {
    organisationId: "organisation_demo",
    organisationHandle: DEMO_ORGANISATION_HANDLE,
    name: "Demo Pâtisserie",
    role: "owner",
    plan: "beta",
    lifecycle: "active",
    configurationVersion: 1,
    organisationLogo: null,
    workspaces: [
      {
        workspaceId: "workspace_demo",
        workspaceHandle: DEMO_WORKSPACE_HANDLE,
        name: WORKSPACE_NAMES[language],
        createdAt: OPENED_AT,
        logo: null,
      },
    ],
  };
}
