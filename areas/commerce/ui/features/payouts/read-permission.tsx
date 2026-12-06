/**
 * Lets an owner or admin allow supplier payout reads for their own role, in
 * place on the Suppliers page. Allow turns the capability on and grants it
 * to the role through the same Access mutations as the Access page; nothing
 * else changes. A Slack channel still needs a grant of its own.
 */
import React from "react";
import { Users } from "lucide-react";

import type {
  AccessControlOption,
  AccessRouteTransport,
} from "@kiji-kinetics/control-api/portal/access-models";
import { workspaceParty } from "@kiji-kinetics/area-organisation-contract/ui/features/access/agent-permission-request";
import {
  accessErrorMessage,
  createGrants,
  enableCapabilities,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-enable";
import { PermissionRequestDialog } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import type { Language } from "@kiji-kinetics/std/language";
import { PAYOUT_MESSAGES } from "./payout-messages";

export type PayoutReadRole = "owner" | "admin";

export type PayoutReadAccess = Pick<
  AccessRouteTransport,
  "read" | "readOptions" | "mutate"
>;

const PAYOUT_READ = {
  capabilityId: "commerce.supplier_payout.read",
  capabilityVersion: 1,
} as const;

/**
 * The subject labels of the Access page's grant dialog. The search and the
 * match of the role read these English labels of the Access settings.
 */
const ROLE_SUBJECT: Readonly<Record<PayoutReadRole, string>> = {
  owner: "Owner role",
  admin: "Admin role",
};

export function PayoutReadPermission(props: {
  readonly organisationId: string;
  readonly workspaceName: string;
  readonly role: PayoutReadRole;
  readonly access: PayoutReadAccess;
  readonly open: boolean;
  readonly onClose: () => void;
  /** Runs after the role may read payouts. */
  readonly onAllowed: () => void;
}): React.ReactNode {
  const language = useLanguage();
  const text = PAYOUT_MESSAGES[language].supplier.permission;
  const roleName = text.roles[props.role];
  const [pending, setPending] = React.useState<"allow" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const { organisationId, role, access, onAllowed } = props;

  const allow = React.useCallback(async (): Promise<boolean> => {
    setPending("allow");
    setError(null);
    try {
      const failure = await allowPayoutReads(
        access,
        organisationId,
        role,
        language,
      );
      if (failure !== null) {
        setError(failure);
        return false;
      }
      onAllowed();
      return true;
    } finally {
      setPending(null);
    }
  }, [access, organisationId, role, onAllowed, language]);

  return (
    <PermissionRequestDialog
      open={props.open}
      onClose={props.onClose}
      requester={{
        name: roleName,
        icon: <Users aria-hidden="true" />,
      }}
      target={workspaceParty(props.workspaceName)}
      title={text.title(roleName)}
      subtitle={text.subtitle(role, props.workspaceName)}
      listHeading={text.listHeading}
      items={[
        {
          id: PAYOUT_READ.capabilityId,
          label: text.read,
          description: text.description(roleName),
          required: true,
        },
      ]}
      selectedIds={[PAYOUT_READ.capabilityId]}
      onSelectionChange={ignoreSelection}
      decision={{
        kind: "grant",
        allowLabel: text.allow,
        denyLabel: text.notNow,
        pending,
        error,
        onAllow: allow,
        onDeny: props.onClose,
      }}
      footnote={text.footnote}
      signedInAs={null}
    />
  );
}

/**
 * Turns payout reads on and grants them to the role. Returns an error
 * message, or null when the role may read payouts.
 */
async function allowPayoutReads(
  access: PayoutReadAccess,
  organisationId: string,
  role: PayoutReadRole,
  language: Language,
): Promise<string | null> {
  const text = PAYOUT_MESSAGES[language].supplier.permission;
  const enabled = await enableCapabilities(
    access,
    organisationId,
    [{ ...PAYOUT_READ, label: text.read }],
    language,
  );
  if (enabled !== null) return enabled;
  const subjects = await access.readOptions(
    organisationId,
    "subjects",
    ROLE_SUBJECT[role].toLowerCase(),
    null,
    null,
  );
  if (!subjects.ok) return accessErrorMessage(subjects.error, language);
  const subject = subjects.value.items.find(
    isRoleSubject.bind(null, ROLE_SUBJECT[role]),
  );
  if (subject === undefined || subject.revision === null)
    return text.roleMissing;
  return createGrants(
    access,
    organisationId,
    [
      {
        subjectRef: { subjectRefId: subject.refId, revision: subject.revision },
        target: {
          kind: "platform",
          capabilityRef: {
            capabilityId: PAYOUT_READ.capabilityId,
            capabilityVersion: PAYOUT_READ.capabilityVersion,
          },
        },
      },
    ],
    language,
  );
}

function isRoleSubject(label: string, option: AccessControlOption): boolean {
  return option.kind === "organisation_role" && option.label === label;
}

function ignoreSelection(): void {}
