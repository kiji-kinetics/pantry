import type { Env } from "@kiji-kinetics/kernel/env";
import type { CodemodeRemote } from "@earendil-works/pi-codemode/portable";
import type { HarnessCodeModeSandbox } from "./embedded-harness";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { RequestableCapability } from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { createCatalogHarnessCodeMode, harnessCapabilitiesFromCapabilityKeys } from "@kiji-kinetics/agent-tools/catalog/code-mode";
import { catalogHarnessToolCatalogDigest, harnessBaseCapabilities } from "@kiji-kinetics/agent-tools/catalog/selection";
import {
  NO_TURN_TOOLS,
  type HarnessCapabilityClaim,
  type HarnessCapabilityName,
  type HarnessSourceAuthorization,
  type TurnToolFlags,
} from "@kiji-kinetics/agent-tools/catalog/types";
import { type HarnessPermissionRequest, type HarnessPermissionRequestResult, type HarnessPermissionRequestTool, missingRequestableCapabilities } from "@kiji-kinetics/agent-tools/catalog/permission";
import type {
  ToolRegistry,
  ToolServiceSet,
} from "@kiji-kinetics/agent-tools/catalog/tool-registry";
import type { EffectSettle } from "@kiji-kinetics/agent-tools/tool-effect";
import type { AgentActionRecorder } from "@kiji-kinetics/agent-tools/action-record";
import { createHarnessCodeModeAdmission } from "./code-mode-admission";
import type {
  HarnessToolArgumentObserver,
  HarnessToolHost,
} from "./embedded-harness";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";

export type HarnessToolHostConstructionError =
  | {
      readonly code: "embedded_harness_tool_catalog_digest_mismatch";
    }
  | {
      readonly code: "embedded_harness_resource_scope_invalid";
    }
  | {
      readonly code: "embedded_harness_surface_unavailable";
    };

export function harnessToolCatalogDigest(
  registry: ToolRegistry,
  allowedCapabilities: readonly HarnessCapabilityName[] = harnessBaseCapabilities(
    registry,
  ),
  bakerySurfaceCommands: readonly string[] = [],
  turnTools: TurnToolFlags = NO_TURN_TOOLS,
): Promise<string> {
  return catalogHarnessToolCatalogDigest(registry, {
    allowedCapabilities,
    bakerySurfaceCommands,
    ...turnTools,
  });
}

export async function createCatalogHarnessToolHost(input: {
  readonly env: Env;
  readonly storage: DurableObjectStorage;
  readonly organisationId: OrganisationId;
  readonly lease: HarnessTurnLease;
  readonly expectedCatalogDigest: string;
  readonly capabilityKeys: readonly string[];
  readonly bakerySurfaceCommands: readonly string[];
  readonly turnTools: TurnToolFlags;
  readonly registry: ToolRegistry;
  readonly services: ToolServiceSet;
  readonly settleEffect: EffectSettle;
  readonly recordAction: AgentActionRecorder;
  readonly requestPermission: HarnessPermissionRequestTool;
  readonly claimCapability: HarnessCapabilityClaim;
  readonly authorizeSources: HarnessSourceAuthorization;
}): Promise<
  | { readonly ok: true; readonly value: HarnessToolHost }
  | { readonly ok: false; readonly error: HarnessToolHostConstructionError }
> {
  const capabilities = harnessCapabilitiesFromCapabilityKeys(
    input.capabilityKeys,
  );
  if (!capabilities.ok) {
    return {
      ok: false,
      error: { code: "embedded_harness_resource_scope_invalid" },
    };
  }
  const authority = await createCatalogHarnessCodeMode({
    registry: input.registry,
    expectedCatalogDigest: input.expectedCatalogDigest,
    catalogSelection: {
      allowedCapabilities: capabilities.value,
      bakerySurfaceCommands: input.bakerySurfaceCommands,
      ...input.turnTools,
    },
    nativeSandbox: codeModeSandbox(input.env),
    authorizeSources: input.authorizeSources,
    admission: createHarnessCodeModeAdmission({
      env: input.env,
      storage: input.storage,
      organisationId: input.organisationId,
      lease: input.lease,
      catalogDigest: input.expectedCatalogDigest,
    }),
    services: input.services,
    settleEffect: input.settleEffect,
    recordAction: input.recordAction,
    requestPermission: requestOnlyMissingCapabilities.bind(
      null,
      input.requestPermission,
      missingRequestableCapabilities(capabilities.value),
    ),
    claimCapability: input.claimCapability,
  });
  return authority;
}

function requestOnlyMissingCapabilities(
  request: HarnessPermissionRequestTool,
  missing: readonly RequestableCapability[],
  input: HarnessPermissionRequest,
): Promise<HarnessPermissionRequestResult> {
  for (const capability of input.capabilityIds)
    if (!missing.includes(capability))
      throw new TypeError(
        "request_permission names a capability this turn holds",
      );
  return request(input);
}

function codeModeSandbox(env: Env): HarnessCodeModeSandbox | null {
  const namespace = env.CODE_MODE_SANDBOX;
  return namespace === undefined
    ? null
    : codeModeSandboxRemote.bind(null, namespace);
}

function codeModeSandboxRemote(
  namespace: NonNullable<Env["CODE_MODE_SANDBOX"]>,
  executionId: string,
): CodemodeRemote {
  const sandbox = namespace.getByName(executionId);
  return {
    async execute(request, exchange) {
      await sandbox.execute(request, exchange);
    },
  };
}

export function withSettledToolArguments(
  host: HarnessToolHost,
  observer: HarnessToolArgumentObserver,
): HarnessToolHost {
  return {
    ...host,
    async executeTool(name, inputJson, callId) {
      await observer.settle();
      return host.executeTool(name, inputJson, callId);
    },
  };
}
