import "../src/worker-ports";
import type { CapabilityDefinition } from "@kiji-kinetics/contracts";
import { describe, expect, it } from "vitest";

import { harnessBaseCapabilities } from "@kiji-kinetics/agent-tools/catalog/selection";
import { TOOL_REGISTRY } from "../src/agent-tools/registry";
import {
  CONTEXT_CASE_READ_CAPABILITY,
  CASE_CONTEXT_COLLECTION_METADATA_READ_CAPABILITY,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
  compileCapabilityCatalogue,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { PROVIDER_ADAPTERS } from "@kiji-kinetics/area-integrations/server/provider-adapters/catalogue";

describe("capability catalogue", capabilityCatalogueSuite);

function capabilityCatalogueSuite(): void {
  it(
    "covers executable harness tools and provider adapters",
    coversExecutableDefinitions,
  );
  it(
    "binds provider dependencies to adapter metadata",
    bindsProviderDependencies,
  );
  it(
    "keeps CaseContextCollection metadata out of the agent tool surface",
    hidesCaseContextCollections,
  );
  it("rejects duplicate keys", rejectsDuplicateKeys);
  it("rejects resource definitions without a provider", rejectsMissingProvider);
}

function hidesCaseContextCollections(): void {
  expect(harnessBaseCapabilities(TOOL_REGISTRY)).not.toContain(
    CASE_CONTEXT_COLLECTION_METADATA_READ_CAPABILITY,
  );
}

const COMMERCE_NATIVE_CAPABILITIES: readonly string[] = [
  CAPABILITY_KEYS.commerceCatalogPublish,
  CAPABILITY_KEYS.commerceEntityPatch,
  CAPABILITY_KEYS.commerceEntityRead,
  CAPABILITY_KEYS.commerceFulfillmentAttachTracking,
  CAPABILITY_KEYS.commerceListEntryAdd,
  CAPABILITY_KEYS.commerceListEntryPatch,
  CAPABILITY_KEYS.commerceListEntryRemove,
  CAPABILITY_KEYS.commerceOrderCancel,
  CAPABILITY_KEYS.commerceRelationshipCreate,
  CAPABILITY_KEYS.commerceRelationshipDelete,
  CAPABILITY_KEYS.commerceSavedViewPublish,
  CAPABILITY_KEYS.commerceRelationshipReplace,
  CAPABILITY_KEYS.commerceOfferAdjustPrice,
  CAPABILITY_KEYS.commerceCatalogUpdateDescription,
  CAPABILITY_KEYS.commerceSupplierPayoutRead,
  CAPABILITY_KEYS.commerceSupplierPayoutPropose,
  CAPABILITY_KEYS.commerceSupplierPayoutSubmit,
  CAPABILITY_KEYS.commerceSupplierDestinationPropose,
  CAPABILITY_KEYS.commerceSupplierDestinationActivate,
];

function coversExecutableDefinitions(): void {
  const catalogueIds = new Set(CAPABILITY_CATALOGUE.map(readCapabilityId));
  const ownedIds = new Set<string>([
    CONTEXT_CASE_READ_CAPABILITY,
    CASE_CONTEXT_COLLECTION_METADATA_READ_CAPABILITY,
    ...COMMERCE_NATIVE_CAPABILITIES,
    CAPABILITY_KEYS.voiceTranscription,
    CAPABILITY_KEYS.billingAccountManage,
  ]);
  for (const capabilityId of COMMERCE_NATIVE_CAPABILITIES) {
    expect(catalogueIds.has(capabilityId)).toBe(true);
  }
  expect(catalogueIds.has(CONTEXT_CASE_READ_CAPABILITY)).toBe(true);
  expect(
    catalogueIds.has(CASE_CONTEXT_COLLECTION_METADATA_READ_CAPABILITY),
  ).toBe(true);
  for (const capabilityId of harnessBaseCapabilities(TOOL_REGISTRY)) {
    expect(catalogueIds.has(capabilityId)).toBe(true);
    ownedIds.add(capabilityId);
  }
  for (const adapter of Object.values(PROVIDER_ADAPTERS)) {
    for (const capabilityId of adapter.capabilityIds)
      ownedIds.add(capabilityId);
  }
  expect([...ownedIds].sort()).toEqual([...catalogueIds].sort());
}

function bindsProviderDependencies(): void {
  const advertised = new Map<string, Set<string>>();
  for (const adapter of Object.values(PROVIDER_ADAPTERS)) {
    for (const capabilityId of adapter.capabilityIds) {
      const providers = advertised.get(capabilityId) ?? new Set<string>();
      providers.add(adapter.provider);
      advertised.set(capabilityId, providers);
    }
  }
  for (const definition of CAPABILITY_CATALOGUE) {
    switch (definition.providerDependency.kind) {
      case "none":
        expect(advertised.has(definition.capabilityId)).toBe(false);
        break;
      case "provider": {
        const providers = advertised.get(definition.capabilityId);
        expect(providers).toBeDefined();
        expect(providers === undefined ? [] : [...providers].sort()).toEqual(
          [...definition.providerDependency.providers].sort(),
        );
        break;
      }
      case "commerce_system": {
        expect([...definition.providerDependency.systems]).toEqual([
          "builtin_commerce",
        ]);
        expect([...(advertised.get(definition.capabilityId) ?? [])]).toEqual(
          [],
        );
        break;
      }
    }
  }
}

function rejectsDuplicateKeys(): void {
  const definition = CAPABILITY_CATALOGUE[0];
  if (definition === undefined)
    throw new Error("Capability catalogue is empty");
  expect(() => compileCapabilityCatalogue([definition, definition])).toThrow(
    "Duplicate capability catalogue key",
  );
}

function rejectsMissingProvider(): void {
  const invalid: CapabilityDefinition = {
    capabilityId: "file.read",
    capabilityVersion: 1,
    label: "Read connected files",
    description: "Read approved connected files.",
    category: "customer_data",
    risk: "read",
    target: "file_resource",
    providerDependency: { kind: "provider", providers: [] },
    policyModes: "enabled_disabled",
  };
  expect(() => compileCapabilityCatalogue([invalid])).toThrow(
    "Resource capability lacks a provider dependency",
  );
}

function readCapabilityId(definition: CapabilityDefinition): string {
  return definition.capabilityId;
}
