import { providerLabel } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import type {
  AccessControlCapabilityView,
  AccessControlGrantView,
} from "@kiji-kinetics/control-api/portal/access-models";
import { ACCESS_TEXTS } from "@kiji-kinetics/control-api/texts/access";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { serverTextIn, type Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { accessMessages } from "./access-messages";

export function serverLabel(text: string, language: Language): string {
  return serverTextIn(language, text, [ACCESS_TEXTS, CAPABILITY_TEXTS]);
}

export function riskLabel(
  risk: AccessControlGrantView["capability"]["risk"],
): string {
  return accessMessages().presentation.risk[risk];
}

export function availabilityLabel(
  value: AccessControlCapabilityView["availability"],
): string {
  return value === "unavailable"
    ? COMMON_MESSAGES[portalLanguage()].unavailable
    : accessMessages().presentation.availability[value];
}

export function modeLabel(value: AccessControlCapabilityView["mode"]): string {
  return accessMessages().presentation.mode[value];
}

export function categoryLabel(value: string): string {
  const known = accessMessages().presentation.category[value];
  if (known !== undefined) return known;
  const spaced = value.replaceAll("_", " ");
  return spaced.length === 0
    ? spaced
    : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function providerDependencyLabel(
  dependency: AccessControlCapabilityView["definition"]["providerDependency"],
): string {
  switch (dependency.kind) {
    case "none":
      return "Kiji Pantry";
    case "provider":
      return dependency.providers
        .map(providerLabel)
        .join(accessMessages().presentation.or);
    case "commerce_system":
      return dependency.systems
        .map(commerceSystemLabel)
        .join(accessMessages().presentation.or);
  }
}

function commerceSystemLabel(system: string): string {
  switch (system) {
    case "builtin_commerce":
      return "Kiji Checkout";
    default:
      return accessMessages().presentation.connectedCommerceSystem;
  }
}

export function connectIntegrationHref(
  integrationsPath: string,
  dependency: AccessControlCapabilityView["definition"]["providerDependency"],
): string {
  if (dependency.kind === "provider" && dependency.providers.length === 1) {
    return `${integrationsPath}?integration=${dependency.providers[0]}`;
  }
  if (dependency.kind === "commerce_system")
    return `${integrationsPath}?integration=commerce`;
  return integrationsPath;
}
