import type { OrganisationListItem } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import type { Language } from "@kiji-kinetics/std/language";

/*
 * The demo shop (apps/portal/src/demo). Each page of the demo is below
 * `DEMO_ROOT`, and the tab answers it with example data. Every other address
 * is the real Portal. The Organisations page lists the demo after the
 * person's own organisations. No organisation gets the demo's handle
 * (`RESERVED_ORGANISATION_HANDLES` in foundation/tenancy). This file holds no
 * demo code, so the real Portal can read it.
 */
export const DEMO_ORGANISATION_HANDLE = "demo-patisserie";
const DEMO_WORKSPACE_HANDLE = "shop";
export const DEMO_ROOT = `/portal/${DEMO_ORGANISATION_HANDLE}`;
/** The first page of the demo: Today of its shop. */
export const DEMO_HOME = `${DEMO_ROOT}/${DEMO_WORKSPACE_HANDLE}`;

export function isDemoPage(pathname: string): boolean {
  return pathname === DEMO_ROOT || pathname.startsWith(`${DEMO_ROOT}/`);
}

const OPENED_AT = Date.parse("2026-04-01T00:00:00.000Z");
const WORKSPACE_NAMES: Readonly<Record<Language, string>> = {
  en: "Shop",
  ja: "店舗",
};

/**
 * The demo's Organisation, the same in the demo's session and on the real
 * Organisations page. Its name is a brand name, the same in each language.
 */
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
