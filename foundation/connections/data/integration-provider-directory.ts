import type { IntegrationDiscoveryDataClass } from "@kiji-kinetics/contracts";
import type { IntegrationProvider } from "./integration-account";

export type ActiveIntegrationProvider = Extract<
  IntegrationProvider,
  "gmail" | "google_drive" | "slack" | "square" | "whatsapp"
>;

export function parseActiveIntegrationProvider(
  value: unknown,
): ActiveIntegrationProvider | null {
  switch (value) {
    case "gmail":
    case "google_drive":
    case "slack":
    case "square":
    case "whatsapp":
      return value;
    default:
      return null;
  }
}

export const PROVIDER_DATA_CLASSES = {
  gmail: ["mail"],
  google_drive: ["files"],
  slack: ["messaging"],
  square: ["payments"],
  whatsapp: ["messaging"],
} as const satisfies {
  readonly [
    P in ActiveIntegrationProvider
  ]: readonly IntegrationDiscoveryDataClass[];
};
