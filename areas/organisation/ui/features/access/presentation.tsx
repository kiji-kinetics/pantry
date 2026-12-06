import { providerLabel } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import type {
  AccessControlCapabilityView,
  AccessControlGrantView,
} from "@kiji-kinetics/control-api/portal/access-models";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { accessMessages } from "./access-messages";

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

/** A known category by its name; another one is its value spelled out. */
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
    case "shopify":
      return "Shopify";
    default:
      return accessMessages().presentation.connectedCommerceSystem;
  }
}

/** Deep link into the Integrations page, opening the exact provider tile when there is one. */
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
