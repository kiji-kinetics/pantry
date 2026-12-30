import type {
  AccessControlCapabilityView,
  AccessControlView,
  AccessError,
  AccessGrantTargetSelection,
  AccessRouteTransport,
} from "@kiji-kinetics/control-api/portal/access-models";
import type { AccessSubjectRef } from "@kiji-kinetics/contracts";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { accessTransportText } from "./api";

const MESSAGES = defineMessages({
  en: {
    notAvailable: (label: string) =>
      `${label} is not available in this workspace.`,
    unreadable: "Access settings could not be read. Refresh and try again.",
  },
  ja: {
    notAvailable: (label) => `${label} はこのワークスペースでは使えません。`,
    unreadable:
      "アクセスの設定を読み込めませんでした。更新して、もう一度お試しください。",
  },
});

export type RequestedCapability = Readonly<{
  capabilityId: string;
  capabilityVersion: number;
  label: string;
}>;

type RequestedGrant = Readonly<{
  subjectRef: AccessSubjectRef;
  target: AccessGrantTargetSelection;
}>;

type AccessMutations = Pick<AccessRouteTransport, "read" | "mutate">;

export async function enableCapabilities(
  access: AccessMutations,
  organisationId: string,
  items: readonly RequestedCapability[],
  language: Language,
): Promise<string | null> {
  for (const item of items) {
    const read = await access.read(organisationId, null, null);
    if (!read.ok) return accessErrorMessage(read.error, language);
    const capability = findCapability(read.value, item);
    if (capability === null)
      return MESSAGES[language].notAvailable(
        CAPABILITY_TEXTS.in(language, item.label),
      );
    if (capability.mode === "enabled") continue;
    const changed = await access.mutate(organisationId, {
      kind: "change_capability_mode",
      expectedRevision: read.value.revision,
      capabilityId: item.capabilityId,
      capabilityVersion: item.capabilityVersion,
      capabilityRevision: capability.revision,
      mode: "enabled",
    });
    if (!changed.ok) return accessErrorMessage(changed.error, language);
  }
  return null;
}

export async function createGrants(
  access: AccessMutations,
  organisationId: string,
  grants: readonly RequestedGrant[],
  language: Language,
): Promise<string | null> {
  for (const grant of grants) {
    const read = await access.read(organisationId, null, null);
    if (!read.ok) return accessErrorMessage(read.error, language);
    const created = await access.mutate(organisationId, {
      kind: "create_grant",
      expectedRevision: read.value.revision,
      subjectRef: grant.subjectRef,
      target: grant.target,
    });
    if (!created.ok) return accessErrorMessage(created.error, language);
  }
  return null;
}

export function mayEnableEvery(
  view: AccessControlView,
  items: readonly RequestedCapability[],
): boolean {
  return items.every(mayEnable.bind(null, view));
}

function mayEnable(
  view: AccessControlView,
  item: RequestedCapability,
): boolean {
  const capability = findCapability(view, item);
  return (
    capability !== null &&
    (capability.mode === "enabled" ||
      capability.actions.kind === "change_capability_mode")
  );
}

export function accessErrorMessage(
  error: AccessError,
  language: Language,
): string {
  return error.kind === "decode"
    ? MESSAGES[language].unreadable
    : accessTransportText(error.message, language);
}

function findCapability(
  view: AccessControlView,
  item: RequestedCapability,
): AccessControlCapabilityView | null {
  for (const capability of view.capabilities)
    if (
      capability.definition.capabilityId === item.capabilityId &&
      capability.definition.capabilityVersion === item.capabilityVersion
    )
      return capability;
  return null;
}
