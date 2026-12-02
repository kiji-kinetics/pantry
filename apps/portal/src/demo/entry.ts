/*
 * Whether this tab shows the demo. `/demo` starts it, and so does a link to a
 * page of the demo, such as a link that someone shared. It stays for the tab
 * until `/demo/exit`. No organisation gets the demo's handle
 * (`allocateOrganisationHandle` in foundation/tenancy). This file has no demo code, so a tab that shows the
 * real Portal loads none.
 */
export const DEMO_ORGANISATION_HANDLE = "demo-patisserie";
export const DEMO_WORKSPACE_HANDLE = "shop";
/** Every page of the demo is below this address. */
export const DEMO_ROOT = `/portal/${DEMO_ORGANISATION_HANDLE}`;

const FLAG = "pantry:demo";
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
  try {
    if (/^\/demo\/exit\/?$/u.test(pathname)) {
      sessionStorage.removeItem(FLAG);
      localStorage.removeItem(REMEMBERED);
      return { kind: "go", to: "/" };
    }
    if (/^\/demo\/?$/u.test(pathname) || isDemoPage(pathname))
      sessionStorage.setItem(FLAG, "1");
    if (sessionStorage.getItem(FLAG) !== "1") return { kind: "off" };
  } catch {
    // Without storage a tab cannot stay in the demo.
    return { kind: "off" };
  }
  return isDemoPage(pathname)
    ? { kind: "on" }
    : { kind: "go", to: `${DEMO_ROOT}/${DEMO_WORKSPACE_HANDLE}` };
}

function isDemoPage(pathname: string): boolean {
  return pathname === DEMO_ROOT || pathname.startsWith(`${DEMO_ROOT}/`);
}
