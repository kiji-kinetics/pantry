import type {
  AccessControlCapabilityView,
  AccessControlView,
  AccessError,
  AccessRouteTransport,
} from "@kiji-kinetics/control-api/portal/access-models";
import type { AccessChangeRequest } from "@kiji-kinetics/control-api/portal/access-changes";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { accessErrorText } from "./api";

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

type AccessMutations = Pick<AccessRouteTransport, "read" | "mutate">;

export async function allowAccess(
  access: AccessMutations,
  organisationId: string,
  requested: Readonly<{
    capabilities: readonly RequestedCapability[];
    grants?: readonly AccessChangeRequest[];
  }>,
  language: Language,
): Promise<string | null> {
  const read = await access.read(organisationId, null, null);
  if (!read.ok) return accessErrorMessage(read.error, language);
  const turnedOff = new Set<string>();
  for (const item of requested.capabilities) {
    const capability = findCapability(read.value, item);
    if (capability === null)
      return MESSAGES[language].notAvailable(
        CAPABILITY_TEXTS.in(language, item.label),
      );
    if (capability.mode !== "enabled") turnedOff.add(item.capabilityId);
  }
  const changes: readonly AccessChangeRequest[] = [
    ...[...turnedOff].map(
      (capabilityId) =>
        ({ kind: "mode", capabilityId, mode: "enabled" }) as const,
    ),
    ...(requested.grants ?? []),
  ];
  if (changes.length === 0) return null;
  const changed = await access.mutate(organisationId, {
    kind: "change",
    changes,
  });
  return changed.ok ? null : accessErrorMessage(changed.error, language);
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

function accessErrorMessage(error: AccessError, language: Language): string {
  return error.kind === "decode"
    ? MESSAGES[language].unreadable
    : accessErrorText(error, language);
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
