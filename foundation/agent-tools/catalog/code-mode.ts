import type { Result } from "@kiji-kinetics/kernel/result";
import {
  CONTEXT_CASE_READ_SCOPE,
  SUPPLIER_PAYOUT_READ_SCOPE,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import {
  CAPABILITY_KEYS,
  EMAIL_MAILBOX_RESOURCE_SCOPE,
  EMAIL_OPERATIONAL_RESOURCE_SCOPE,
  SLACK_MESSAGE_RESOURCE_SCOPE,
  WHATSAPP_SUPPORT_ACTIVE_CASES_SCOPE,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRequestableCapability } from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { parseCapabilityKey } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import {
  type CatalogToolAuthority,
  executeCatalogTool,
  executeNativeCatalogTool,
} from "./execute";
import type { HarnessPermissionRequestTool } from "./permission";
import {
  catalogHarnessToolCatalogDigest,
  harnessBaseCapabilities,
  selectCatalogDefinitions,
} from "./selection";
import type { EffectSettle } from "../tool-effect";
import type { AgentActionRecorder, ToolCallSummary } from "../action-record";
import {
  toolAvailable,
  type ToolRegistry,
  type ToolServiceSet,
} from "./tool-registry";
import type {
  HarnessCapabilityClaim,
  HarnessCapabilityClaimInput,
  HarnessCapabilityName,
  HarnessCatalogSelection,
  HarnessCodeModeAdmission,
  HarnessCodeModeAuthority,
  HarnessCodeModeConstructionError,
  HarnessCodeModeSandbox,
  HarnessResourceScopeError,
  HarnessSourceAuthorization,
} from "./types";

export const MAX_CODE_MODE_SOURCE_BYTES = 64 * 1024;

/**
 * The scopes of the capabilities that select no tool. The code that serves
 * the record checks the grant itself.
 */
const SCOPES_WITH_NO_TOOL: ReadonlySet<string> = new Set([
  CONTEXT_CASE_READ_SCOPE,
  SUPPLIER_PAYOUT_READ_SCOPE,
]);

export function harnessCapabilitiesFromCapabilityKeys(
  capabilityKeys: readonly string[],
): Result<readonly HarnessCapabilityName[], HarnessResourceScopeError> {
  const capabilities: HarnessCapabilityName[] = [];
  const seen = new Set<HarnessCapabilityName>();
  const resourceDerived = new Set<HarnessCapabilityName>();
  for (const scope of capabilityKeys) {
    if (SCOPES_WITH_NO_TOOL.has(scope)) continue;
    if (scope.startsWith("provider:")) {
      const providerCapability = capabilityFromProviderResourceScope(scope);
      if (providerCapability === null) {
        return {
          ok: false,
          error: { code: "embedded_harness_resource_scope_invalid", scope },
        };
      }
      resourceDerived.add(providerCapability);
      if (!seen.has(providerCapability)) {
        seen.add(providerCapability);
        capabilities.push(providerCapability);
      }
      continue;
    }
    if (scope.startsWith("file:")) {
      const fileCapability = capabilityFromFileResourceScope(scope);
      if (fileCapability === null) {
        return {
          ok: false,
          error: { code: "embedded_harness_resource_scope_invalid", scope },
        };
      }
      resourceDerived.add(fileCapability);
      if (!seen.has(fileCapability)) {
        seen.add(fileCapability);
        capabilities.push(fileCapability);
      }
      continue;
    }
    const capability = capabilityFromResourceScope(scope);
    if (
      capability === null ||
      (seen.has(capability) && !resourceDerived.has(capability))
    ) {
      return {
        ok: false,
        error: { code: "embedded_harness_resource_scope_invalid", scope },
      };
    }
    if (seen.has(capability)) {
      continue;
    }
    seen.add(capability);
    capabilities.push(capability);
  }
  capabilities.sort(compareCapabilities);
  return { ok: true, value: Object.freeze(capabilities) };
}

export async function createCatalogHarnessCodeMode(input: {
  /** The tools of the Worker, in catalog order. */
  readonly registry: ToolRegistry;
  readonly expectedCatalogDigest: string;
  readonly catalogSelection?: HarnessCatalogSelection;
  /**
   * Absent: this host has no native Code Mode. `null`: it has, and this
   * deployment lacks the sandbox Worker.
   */
  readonly nativeSandbox?: HarnessCodeModeSandbox | null;
  /** Required for native Code Mode. Without it every replayed result is denied. */
  readonly authorizeSources?: HarnessSourceAuthorization;
  /**
   * The services of each tool family, by family name. A tool whose service
   * is absent fails with its `unavailable` text.
   */
  readonly services: ToolServiceSet;
  readonly requestPermission?: HarnessPermissionRequestTool;
  /** Runs the exit checks of an effect tool. A Session gives it. */
  readonly settleEffect?: EffectSettle;
  /** Writes the action record of each call that is not a read (FND-09). */
  readonly recordAction?: AgentActionRecorder;
  readonly admission: HarnessCodeModeAdmission;
  readonly claimCapability: HarnessCapabilityClaim;
}): Promise<
  Result<HarnessCodeModeAuthority, HarnessCodeModeConstructionError>
> {
  const catalogSelection = input.catalogSelection ?? {
    allowedCapabilities: harnessBaseCapabilities(input.registry),
  };
  const definitions = selectCatalogDefinitions(
    input.registry,
    catalogSelection,
  );
  const catalogDigest = await catalogHarnessToolCatalogDigest(
    input.registry,
    catalogSelection,
  );
  if (catalogDigest !== input.expectedCatalogDigest) {
    return {
      ok: false,
      error: { code: "embedded_harness_tool_catalog_digest_mismatch" },
    };
  }
  // A catalog that offers a surface tool with no handler would fail at each
  // call, so the host refuses it here.
  const surfaceCommands = new Set(catalogSelection.bakerySurfaceCommands ?? []);
  if (
    input.registry.tools.some(
      (tool) =>
        tool.selection.kind === "surface" &&
        surfaceCommands.has(tool.selection.command) &&
        !toolAvailable(tool, input.services),
    )
  ) {
    return {
      ok: false,
      error: { code: "embedded_harness_surface_unavailable" },
    };
  }
  const claimedCapabilities: ClaimedCapabilities = new Map();
  // The outcome of each call of this host, by call ID, for the call list of
  // a script.
  const callSummaries = new Map<string, ToolCallSummary>();
  const authority: CatalogToolAuthority = {
    registry: input.registry,
    definitions,
    services: input.services,
    requestPermission: input.requestPermission,
    ...(input.settleEffect === undefined
      ? {}
      : { settleEffect: input.settleEffect }),
    ...(input.recordAction === undefined
      ? {}
      : { recordAction: input.recordAction }),
    observeCall: callSummaries.set.bind(callSummaries),
    claimCapability: recordCapabilityClaim.bind(
      null,
      claimedCapabilities,
      input.claimCapability,
    ),
  };
  return {
    ok: true,
    value: {
      mode: "hybrid",
      catalogDigest,
      definitions,
      codeMode:
        input.nativeSandbox === undefined
          ? { kind: "disabled" }
          : {
              kind: "enabled",
              sandbox: input.nativeSandbox,
              admission: input.admission,
              executeTool: executeNativeCatalogTool.bind(null, authority),
              claimedCapabilities: readClaimedCapabilities.bind(
                null,
                claimedCapabilities,
              ),
              callSummary: (callId) => callSummaries.get(callId) ?? null,
              authorizeSources: authorizeRecordedSources.bind(
                null,
                catalogSelection.allowedCapabilities,
                input.authorizeSources,
              ),
            },
      claimCapability: input.claimCapability,
      executeTool: executeCatalogTool.bind(null, authority, { kind: "direct" }),
    },
  };
}

/** The capabilities that each call of this host claimed, by call ID. */
type ClaimedCapabilities = Map<string, Set<HarnessCapabilityName>>;

async function recordCapabilityClaim(
  claimed: ClaimedCapabilities,
  claimCapability: HarnessCapabilityClaim,
  input: HarnessCapabilityClaimInput,
): ReturnType<HarnessCapabilityClaim> {
  const result = await claimCapability(input);
  if (result.ok) {
    const capabilities = claimed.get(input.callId) ?? new Set();
    capabilities.add(input.capability);
    claimed.set(input.callId, capabilities);
  }
  return result;
}

function readClaimedCapabilities(
  claimed: ClaimedCapabilities,
  callId: string,
): readonly string[] {
  return [...(claimed.get(callId) ?? [])].sort();
}

/**
 * A recorded source is a name from storage. It counts only when this turn's
 * catalog still allows the capability, and current authority still grants it.
 */
async function authorizeRecordedSources(
  allowed: readonly HarnessCapabilityName[],
  authorizeSources: HarnessSourceAuthorization | undefined,
  capabilities: readonly string[],
): Promise<Result<null, { readonly detail: string }>> {
  if (authorizeSources === undefined) {
    return { ok: false, error: { detail: "source_authorization_unavailable" } };
  }
  const sources: HarnessCapabilityName[] = [];
  for (const capability of capabilities) {
    const source = allowed.find(sameCapability.bind(null, capability));
    if (source === undefined) {
      return { ok: false, error: { detail: "source_outside_catalog" } };
    }
    sources.push(source);
  }
  return authorizeSources(sources);
}

function sameCapability(
  name: string,
  capability: HarnessCapabilityName,
): boolean {
  return capability === name;
}

/** The platform capabilities that a turn gets and that no agent asks for. */
const GIVEN_CAPABILITIES = [
  CAPABILITY_KEYS.integrationDiscoveryRead,
  CAPABILITY_KEYS.messageAttachmentInspect,
  CAPABILITY_KEYS.messageLinkRead,
  CAPABILITY_KEYS.workspaceQuery,
] as const;

function capabilityFromResourceScope(
  scope: string,
): HarnessCapabilityName | null {
  const match = /^platform:(.+):1$/u.exec(scope);
  if (match === null) {
    return null;
  }
  const name = match[1];
  return isRequestableCapability(name)
    ? name
    : (GIVEN_CAPABILITIES.find((given) => given === name) ?? null);
}

function capabilityFromProviderResourceScope(
  scope: string,
): HarnessCapabilityName | null {
  const providerPrefix = "provider:";
  if (!scope.startsWith(providerPrefix)) {
    return null;
  }
  const capabilityStart = providerPrefix.length;
  const capabilityEnd = scope.indexOf(":", capabilityStart);
  if (capabilityEnd < 0) {
    return null;
  }
  const versionStart = capabilityEnd + 1;
  const versionEnd = scope.indexOf(":", versionStart);
  if (versionEnd < 0) {
    return null;
  }
  const accountStart = versionEnd + 1;
  const accountEnd = scope.indexOf(":", accountStart);
  if (accountEnd < 0) {
    return null;
  }
  const capabilityId = scope.slice(capabilityStart, capabilityEnd);
  const version = scope.slice(versionStart, versionEnd);
  const integrationAccountId = scope.slice(accountStart, accountEnd);
  const resourceScope = scope.slice(accountEnd + 1);
  if (
    version !== "1" ||
    integrationAccountId.length === 0 ||
    resourceScope.length === 0
  ) {
    return null;
  }
  switch (capabilityId) {
    case CAPABILITY_KEYS.commerceEntityPlaneContext:
    case CAPABILITY_KEYS.commerceActionPropose:
    case CAPABILITY_KEYS.fileRead:
    case CAPABILITY_KEYS.workspaceQuery:
      return capabilityId;
    case CAPABILITY_KEYS.whatsappSupportRead:
    case CAPABILITY_KEYS.whatsappSupportReplySend:
      return resourceScope === WHATSAPP_SUPPORT_ACTIVE_CASES_SCOPE
        ? capabilityId
        : null;
    case CAPABILITY_KEYS.emailMailboxRead:
    case CAPABILITY_KEYS.emailReplyPropose:
      return resourceScope === EMAIL_MAILBOX_RESOURCE_SCOPE
        ? capabilityId
        : null;
    case CAPABILITY_KEYS.emailOperationalPropose:
      return resourceScope === EMAIL_OPERATIONAL_RESOURCE_SCOPE
        ? capabilityId
        : null;
    case CAPABILITY_KEYS.slackMessagePropose:
      return resourceScope === SLACK_MESSAGE_RESOURCE_SCOPE
        ? capabilityId
        : null;
    default:
      return null;
  }
}

function capabilityFromFileResourceScope(
  scope: string,
): HarnessCapabilityName | null {
  const parsed = parseCapabilityKey(scope);
  return parsed.ok &&
    parsed.value.kind === "file_resource" &&
    parsed.value.capabilityId === CAPABILITY_KEYS.fileRead
    ? CAPABILITY_KEYS.fileRead
    : null;
}

function compareCapabilities(
  left: HarnessCapabilityName,
  right: HarnessCapabilityName,
): number {
  return left.localeCompare(right);
}
