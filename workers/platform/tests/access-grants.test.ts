import "../src/worker-ports";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type {
  CommerceCommandAuthorityContext,
  CommerceAuthorityScope,
  CommerceEntityAuthority,
} from "@kiji-kinetics/commerce-contracts";
import {
  parseCommerceEntityPlaneCommand,
  parseCommerceGraphQuery,
  parseEntityPlaneCommand,
} from "@kiji-kinetics/commerce-client";
import { describe, expect, it } from "vitest";

import {
  compileCommerceReadAuthorities,
  commerceCommandGrantMatches,
} from "@kiji-kinetics/area-commerce/server/entity-plane/grant-authorities";
import { compileSelectedGrantSet } from "@kiji-kinetics/authority/authorization/access-grants/compiler";
import {
  encodeProviderCapabilityKey,
  parseCapabilityKey,
  parseStoredAuthorityPartition,
  selectActiveGrants,
  type AccessGrant,
  type ImmutableCapabilityDefinition,
} from "@kiji-kinetics/authority/authorization/access-grants/index";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { parseAccessGrantRow } from "@kiji-kinetics/authority/data/access-grants";
import { prepareCapabilityPolicyWrite } from "@kiji-kinetics/authority/data/capability-policy";
import {
  parseApprovalRole,
  parsePersonRoleOperation,
  parsePersonRoleRecords,
} from "@kiji-kinetics/authority/data/person-authz";
import { parseOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import { parseStoredRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import { parseStrictPersonId } from "@kiji-kinetics/kernel/ids";
import type { Variant } from "@kiji-kinetics/type-utils";
import { requireOrganisationId } from "./test-ids";

const TEST_GRANT_PROVENANCE = {
  kind: "operator",
  userId: "user_47369a65-b51a-5eec-987f-ed5bd2d84e05",
  mutationReceiptId: "receipt_test",
} as const;

describe("stored access records", () => {
  it("round-trips canonical provider capability keys", () => {
    const definition = providerDefinition();
    const key = encodeProviderCapabilityKey(definition);
    expect(key).toBe(
      "provider:stripe.refund.create:1:account_alpha:stripe:charge:ch_1",
    );
    expect(parseCapabilityKey(key)).toEqual({ ok: true, value: definition });
    const scoped = {
      ...definition,
      resourceScope: "commerce:publish_catalog_listing:offer_1",
    };
    expect(parseCapabilityKey(encodeProviderCapabilityKey(scoped))).toEqual({
      ok: true,
      value: scoped,
    });
    expect(
      parseCapabilityKey(
        "provider:stripe.refund.create:nope:account_alpha:stripe:charge:ch_1",
      ).ok,
    ).toBe(false);
  });

  it("round-trips mailbox and WhatsApp support subjects from D1", () => {
    const subjects = [
      {
        kind: "agent_mailbox",
        integrationAccountId: "ia_gmail",
        mailboxBindingId: "mailbox_support",
        bindingRevision: 2,
      },
      {
        kind: "whatsapp_support",
        integrationAccountId: "ia_whatsapp",
        supportBindingId: "support_primary",
        bindingRevision: 3,
      },
    ] as const;
    for (const [index, subject] of subjects.entries()) {
      const parsed = parseAccessGrantRow(
        requireOrganisationId("organisation_alpha"),
        {
          grantId: `subject_grant_${index}`,
          organisationId: "organisation_alpha",
          subjectJson: JSON.stringify(subject),
          targetJson: JSON.stringify(
            activeGrant("organisation_alpha", "target").target,
          ),
          provenanceJson: JSON.stringify(TEST_GRANT_PROVENANCE),
          lifecycle: "active",
          revision: 1,
          reason: null,
          changedAt: 100,
        },
      );
      expect(parsed).toEqual({
        ok: true,
        value: expect.objectContaining({ subject }),
      });
    }

    const missingRevision = parseAccessGrantRow(
      requireOrganisationId("organisation_alpha"),
      {
        grantId: "subject_grant_missing_revision",
        organisationId: "organisation_alpha",
        subjectJson: JSON.stringify({
          kind: "agent_mailbox",
          integrationAccountId: "ia_gmail",
          mailboxBindingId: "mailbox_support",
        }),
        targetJson: JSON.stringify(
          activeGrant("organisation_alpha", "target").target,
        ),
        provenanceJson: JSON.stringify(TEST_GRANT_PROVENANCE),
        lifecycle: "active",
        revision: 1,
        reason: null,
        changedAt: 100,
      },
    );
    expect(missingRevision).toEqual({
      ok: false,
      error: { code: "invalid_grant_subject", field: "subject.kind" },
    });
  });

  it("parses a stored WhatsApp partition and refuses one without a digest", () => {
    const partition = {
      digest: "a".repeat(64),
      key: {
        kind: "whatsapp_support",
        organisationId: "organisation_1",
        integrationAccountId: "integration_whatsapp_1",
        supportBindingId: "binding_whatsapp_1",
        bindingRevision: 2,
        ingressPolicyVersion: 4,
      },
      selectedGrantSetDigest: "b".repeat(64),
      capabilityKeys: ["platform:commerce_entity_context:1"],
      policyVersion: "policy_1",
    };
    expect(parseStoredAuthorityPartition(partition)).toEqual({
      ok: true,
      value: partition,
    });
    expect(
      parseStoredAuthorityPartition({ ...partition, digest: undefined }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_authority_partition", field: "digest" },
    });
    expect(
      parseStoredAuthorityPartition({
        ...partition,
        capabilityKeys: undefined,
      }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_authority_partition", field: "capabilityKeys" },
    });
    expect(
      parseStoredAuthorityPartition({ ...partition, policyVersion: 1 }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_authority_partition", field: "policyVersion" },
    });
  });

  it("refuses a stored authority without its role", () => {
    expect(
      parseStoredRequestAuthority({ ...directAuthority(), role: undefined }),
    ).toEqual({
      ok: false,
      error: { code: "missing_field", field: "requestAuthority.role" },
    });
  });

  it("selects no revoked grant", () => {
    const grant = activeGrant("organisation_alpha", "removed_grant");
    const select = (grants: readonly AccessGrant[]) =>
      selectActiveGrants({
        organisationId: requireOrganisationId("organisation_alpha"),
        authority: directAuthority(),
        grants,
      });
    expect(select([grant])).toEqual({ ok: true, value: [grant] });
    expect(
      select([
        {
          ...grant,
          lifecycle: {
            kind: "revoked",
            revision: 2,
            revokedAt: 20,
            reason: "removed",
          },
        },
      ]),
    ).toEqual({ ok: true, value: [] });
  });

  it("refuses an approval role without its person and an unknown role", () => {
    expect(
      parsePersonRoleRecords(
        requireOrganisationId("organisation_alpha"),
        [],
        [{ personId: "person_other", role: "approve" }],
      ),
    ).toEqual({ ok: false, error: { code: "invalid_person_record" } });
    expect(parseStrictPersonId("alice")).toBeNull();
    expect(parseApprovalRole("command")).toBeNull();
    expect(["grant", "revoke", "delete"].map(parsePersonRoleOperation)).toEqual(
      ["grant", "revoke", null],
    );
  });

  it("refuses to store a mode that the capability does not have", () => {
    expect(() =>
      prepareCapabilityPolicyWrite({} as never, {} as never, {
        kind: "materialize",
        capabilityId: CAPABILITY_KEYS.contextCaseRead,
        mode: "approval_required",
        provenance: {
          kind: "baseline",
          profile: "read_and_propose",
          profileVersion: 1,
          materializationReceiptId: "receipt_invalid_mode",
        },
        now: 100,
      }),
    ).toThrow("Invalid capability policy write: mode");
  });

  it("refuses a policy snapshot without its conversation risk", () => {
    expect(
      parseOrganisationPolicySnapshot({
        version: 13,
        egress: {
          allowedHosts: [],
          injections: [],
          modelRoute: { baseUrl: "https://model-gateway.internal" },
        },
        authz: {
          allowedTools: [],
          deniedTools: [],
          approvalRequired: [],
          maxBudget: null,
        },
        createdAt: 13_000,
      }),
    ).toEqual({
      ok: false,
      error: {
        code: "policy_snapshot_invalid",
        detail: "conversationRisk object required",
      },
    });
  });

  it("parses only strict entity-plane grant scope branches", () => {
    const base = {
      grantId: "commerce_read_grant",
      organisationId: "organisation_alpha",
      subjectJson: JSON.stringify({
        kind: "organisation_role",
        role: "operator",
      }),
      provenanceJson: JSON.stringify(TEST_GRANT_PROVENANCE),
      lifecycle: "active",
      revision: 1,
      reason: null,
      changedAt: 100,
    };
    const read = parseAccessGrantRow(
      requireOrganisationId("organisation_alpha"),
      {
        ...base,
        targetJson: JSON.stringify({
          kind: "commerce_read",
          capabilityId: "commerce.entity.read",
          capabilityVersion: 1,
          scope: { kind: "commerce_list", listId: "list_products" },
        }),
      },
    );
    expect(read).toEqual({
      ok: true,
      value: expect.objectContaining({
        target: {
          kind: "commerce_read",
          capabilityId: "commerce.entity.read",
          capabilityVersion: 1,
          scope: { kind: "commerce_list", listId: "list_products" },
        },
      }),
    });

    const command = parseAccessGrantRow(
      requireOrganisationId("organisation_alpha"),
      {
        ...base,
        grantId: "commerce_command_grant",
        targetJson: JSON.stringify({
          kind: "commerce_command",
          capabilityId: "commerce.entity.patch",
          capabilityVersion: 1,
          scope: {
            kind: "entity_type",
            entityTypeId: { origin: "system", typeId: "product" },
          },
          target: {
            kind: "custom_entity_type",
            typeId: "custom_product",
            revision: 3,
          },
        }),
      },
    );
    expect(command.ok).toBe(true);
    if (!command.ok) throw new Error("command grant fixture failed");
    expect(command.value.target).toEqual(
      expect.objectContaining({
        kind: "commerce_command",
        target: {
          kind: "custom_entity_type",
          typeId: "custom_product",
          revision: 3,
        },
      }),
    );

    const malformed = parseAccessGrantRow(
      requireOrganisationId("organisation_alpha"),
      {
        ...base,
        targetJson: JSON.stringify({
          kind: "commerce_read",
          capabilityId: "commerce.entity.read",
          capabilityVersion: 1,
          scope: { kind: "entity_type" },
        }),
      },
    );
    expect(malformed).toEqual({
      ok: false,
      error: { code: "invalid_grant_target", field: "target.scope" },
    });
  });

  it("compiles explicit commerce reads and leaves responsibility scopes inert", () => {
    const context = commerceContext();
    const entityTypeQuery = parseCommerceGraphQuery({
      kind: "entity_type_page",
      entityTypeId: { origin: "system", typeId: "product" },
      filter: { kind: "all" },
      sorts: [],
      pagination: { limit: 1, cursor: null },
      traversal: { maxDepth: 0, resultLimit: 1 },
    });
    if (entityTypeQuery.kind !== "entity_type_page")
      throw new Error("entity type fixture failed");
    const scope: Variant<
      CommerceAuthorityScope,
      "entity_type" | "commerce_list" | "saved_selector"
    > = {
      kind: "entity_type",
      entityTypeId: entityTypeQuery.entityTypeId,
    };
    const grant = commerceReadGrant("commerce_read_grant", scope);
    const compiled = compileCommerceReadAuthorities({
      organisationId: requireOrganisationId("organisation_alpha"),
      authority: directAuthority(),
      selectedGrants: [grant],
      capabilityId: "commerce.entity.read",
      capabilityVersion: 1,
      context,
    });
    expect(compiled).toEqual({
      ok: true,
      value: [
        {
          grantId: "commerce_read_grant",
          grantRevision: 1,
          authority: { kind: "entity_read", context, scope },
        },
      ],
    });

    const noImplicitAuthority = compileCommerceReadAuthorities({
      organisationId: requireOrganisationId("organisation_alpha"),
      authority: directAuthority(),
      selectedGrants: [],
      capabilityId: "commerce.entity.read",
      capabilityVersion: 1,
      context,
    });
    expect(noImplicitAuthority).toEqual({ ok: true, value: [] });
    const generic = compileSelectedGrantSet({
      organisationId: requireOrganisationId("organisation_alpha"),
      authority: directAuthority(),
      selectedGrants: [grant],
      organisationAllowedTools: ["commerce.entity.read"],
    });
    expect(generic).toEqual(
      expect.objectContaining({
        ok: true,
        value: expect.objectContaining({ capabilities: [] }),
      }),
    );
  });

  it("matches commerce commands by exact scope, resource class, and revision", () => {
    const context = commerceContext();
    const entityQuery = parseCommerceGraphQuery({
      kind: "entity_by_ref",
      reference: {
        origin: "custom",
        typeId: "custom_product",
        entityId: "product_1",
      },
      filter: null,
      traversal: { maxDepth: 0, resultLimit: 1 },
    });
    if (
      entityQuery.kind !== "entity_by_ref" ||
      entityQuery.reference.origin !== "custom"
    ) {
      throw new Error("entity fixture failed");
    }
    const entityRef = entityQuery.reference;
    const command = parseCommerceEntityPlaneCommand({
      kind: "patch_custom_entity",
      command: {
        entityRef,
        typeRevision: 1,
        expectedRevision: 3,
        attributes: [],
        displayName: null,
      },
    });
    if (command.kind !== "patch_custom_entity")
      throw new Error("command authority fixture failed");
    const scope = {
      kind: "entity",
      entityRef,
    } satisfies CommerceAuthorityScope;
    const authority: CommerceEntityAuthority = {
      kind: "entity_command",
      context,
      scope,
      target: { entityRef, expectedRevision: command.command.expectedRevision },
    };
    const grant: AccessGrant = {
      grantId: "commerce_command_grant",
      organisationId: requireOrganisationId("organisation_alpha"),
      subject: { kind: "organisation_role", role: "operator" },
      target: {
        kind: "commerce_command",
        capabilityId: "commerce.entity.patch",
        capabilityVersion: 1,
        scope,
        target: {
          kind: "custom_entity",
          entityRef,
          revision: command.command.expectedRevision,
        },
      },
      provenance: TEST_GRANT_PROVENANCE,
      lifecycle: { kind: "active", revision: 1, activatedAt: 100 },
    };
    expect(
      commerceCommandGrantMatches({
        grant,
        capabilityId: "commerce.entity.patch",
        capabilityVersion: 1,
        authority,
      }),
    ).toBe(true);
    const changedCommand = parseCommerceEntityPlaneCommand({
      kind: "patch_custom_entity",
      command: {
        entityRef,
        typeRevision: 1,
        expectedRevision: 4,
        attributes: [],
        displayName: null,
      },
    });
    if (changedCommand.kind !== "patch_custom_entity")
      throw new Error("changed command fixture failed");
    expect(
      commerceCommandGrantMatches({
        grant: {
          ...grant,
          target: {
            kind: "commerce_command",
            capabilityId: "commerce.entity.patch",
            capabilityVersion: 1,
            scope,
            target: {
              kind: "custom_entity",
              entityRef,
              revision: changedCommand.command.expectedRevision,
            },
          },
        },
        capabilityId: "commerce.entity.patch",
        capabilityVersion: 1,
        authority,
      }),
    ).toBe(false);
    const differentResourceCommand = parseCommerceEntityPlaneCommand({
      kind: "publish_custom_entity_type",
      command: { target: { typeId: "custom_product", revision: 3 } },
    });
    if (differentResourceCommand.kind !== "publish_custom_entity_type")
      throw new Error("different resource fixture failed");
    expect(
      commerceCommandGrantMatches({
        grant: {
          ...grant,
          target: {
            kind: "commerce_command",
            capabilityId: "commerce.entity.patch",
            capabilityVersion: 1,
            scope,
            target: {
              kind: "custom_entity_type",
              typeId: differentResourceCommand.command.target.typeId,
              revision: differentResourceCommand.command.target.revision,
            },
          },
        },
        capabilityId: "commerce.entity.patch",
        capabilityVersion: 1,
        authority,
      }),
    ).toBe(false);
  });
});

function activeGrant(organisation: string, grantId: string): AccessGrant {
  return {
    grantId,
    organisationId: requireOrganisationId(organisation),
    subject: { kind: "organisation_role", role: "operator" },
    target: {
      kind: "platform_capability",
      capabilityId: "commerce.entity_plane.context",
      capabilityVersion: 1,
    },
    provenance: TEST_GRANT_PROVENANCE,
    lifecycle: { kind: "active", revision: 1, activatedAt: 100 },
  };
}

function providerDefinition(): ImmutableCapabilityDefinition & {
  readonly kind: "provider_resource";
} {
  return {
    kind: "provider_resource",
    capabilityId: "stripe.refund.create",
    capabilityVersion: 1,
    integrationAccountId: "account_alpha",
    resourceScope: "stripe:charge:ch_1",
  };
}

function directAuthority(): RequestAuthority {
  return {
    kind: "direct_conversation",
    organisationId: requireOrganisationId("organisation_alpha"),
    requesterPersonId: "person_alice",
    membershipRevision: 4,
    role: "operator",
    connectorId: "slack",
    integrationAccountId: "account_alpha",
    conversationId: "conversation_alpha",
  };
}

function commerceReadGrant(
  grantId: string,
  scope: Variant<
    CommerceAuthorityScope,
    "entity_type" | "commerce_list" | "saved_selector"
  >,
): AccessGrant {
  return {
    grantId,
    organisationId: requireOrganisationId("organisation_alpha"),
    subject: { kind: "organisation_role", role: "operator" },
    target: {
      kind: "commerce_read",
      capabilityId: "commerce.entity.read",
      capabilityVersion: 1,
      scope,
    },
    provenance: TEST_GRANT_PROVENANCE,
    lifecycle: { kind: "active", revision: 1, activatedAt: 100 },
  };
}

function commerceContext(): CommerceCommandAuthorityContext {
  const request = parseEntityPlaneCommand({
    organisationId: "organisation_alpha",
    merchantId: "merchant_alpha",
    commandId: "command_context",
    expectedMerchantRevision: 0,
    authority: {
      kind: "entity_create",
      context: {
        organisationId: "organisation_alpha",
        merchantId: "merchant_alpha",
        principalId: "principal_alpha",
        sensitivityCeiling: "restricted",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        causation: { kind: "command", commandId: "command_context" },
      },
      scope: {
        kind: "entity_type",
        entityTypeId: { origin: "custom", typeId: "custom_context" },
      },
      target: { entityId: "context_entity", typeId: "custom_context" },
    },
    command: {
      kind: "create_custom_entity",
      command: {
        entityId: "context_entity",
        typeId: "custom_context",
        typeRevision: 1,
        displayName: "Context Entity",
        attributes: [],
        sensitivity: "public",
      },
    },
  });
  if (request.authority.kind !== "entity_create")
    throw new Error("authority fixture failed");
  return request.authority.context;
}
