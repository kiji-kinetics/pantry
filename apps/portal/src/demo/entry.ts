import {
  DEMO_ORGANISATION_HANDLE,
  DEMO_ROOT,
  DEMO_WORKSPACE_HANDLE,
  isDemoPage,
} from "@kiji-kinetics/surface-portal/ui/demo-organisation";

/*
 * Whether this tab shows the demo. The demo shows only its own pages:
 * `/demo` opens its first page, and a link to a page of the demo, such as a
 * link that someone shared, opens that page. Any other address is the real
 * Portal, so a tab leaves the demo when it opens one (`install.ts`). This
 * file has no demo code, so a tab that shows the real Portal loads none.
 */
const DEMO_HOME = `${DEMO_ROOT}/${DEMO_WORKSPACE_HANDLE}`;

/**
 * The Portal remembers the Organisation ID of each handle that it opened, and
 * the Organisations page reads each remembered Organisation early. The demo's
 * ID is not an Organisation of Pantry, so the real Portal forgets it.
 */
const REMEMBERED = `pantry:organisation-id:${DEMO_ORGANISATION_HANDLE}`;

export type DemoEntry =
  | Readonly<{ kind: "off" }>
  | Readonly<{ kind: "on" }>
  /** The tab loads this address next, and it renders nothing before. */
  | Readonly<{ kind: "go"; to: string }>;

/**
 * The demo loads its own address and does not rename the page: the browser
 * gives a document the cookies of the address that it was loaded from.
 */
export function demoEntry(pathname: string): DemoEntry {
  if (/^\/demo\/?$/u.test(pathname)) return { kind: "go", to: DEMO_HOME };
  // The old way out of the demo. Any page outside the demo now ends it.
  if (/^\/demo\/exit\/?$/u.test(pathname)) return { kind: "go", to: "/portal" };
  if (isDemoPage(pathname)) return { kind: "on" };
  forgetDemoOrganisation();
  return { kind: "off" };
}

function forgetDemoOrganisation(): void {
  try {
    localStorage.removeItem(REMEMBERED);
  } catch {
    // Without storage the Portal remembers no Organisation.
  }
}
