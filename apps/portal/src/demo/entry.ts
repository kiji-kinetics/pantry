import {
  DEMO_HOME,
  DEMO_ORGANISATION_HANDLE,
  isDemoPage,
} from "@kiji-kinetics/surface-portal/ui/demo-organisation";

const REMEMBERED = `pantry:organisation-id:${DEMO_ORGANISATION_HANDLE}`;

export type DemoEntry =
  | Readonly<{ kind: "off" }>
  | Readonly<{ kind: "on" }>
  | Readonly<{ kind: "go"; to: string }>;

export function demoEntry(pathname: string): DemoEntry {
  if (/^\/demo\/?$/u.test(pathname)) return { kind: "go", to: DEMO_HOME };
  if (/^\/demo\/exit\/?$/u.test(pathname)) return { kind: "go", to: "/portal" };
  if (isDemoPage(pathname)) return { kind: "on" };
  forgetDemoOrganisation();
  return { kind: "off" };
}

function forgetDemoOrganisation(): void {
  try {
    localStorage.removeItem(REMEMBERED);
  } catch {}
}
