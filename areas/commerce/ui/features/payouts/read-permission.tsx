import React from "react";
import { Users } from "lucide-react";

import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { workspaceParty } from "@kiji-kinetics/area-organisation-contract/ui/features/access/agent-permission-request";
import { allowAccess } from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-enable";
import { PermissionRequestDialog } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { PAYOUT_MESSAGES } from "./payout-messages";

export type PayoutReadRole = "owner" | "admin";

export type PayoutReadAccess = Pick<AccessRouteTransport, "read" | "mutate">;

const PAYOUT_READ = {
  capabilityId: "commerce.supplier_payout.read",
  capabilityVersion: 1,
} as const;

export function PayoutReadPermission(props: {
  readonly organisationId: string;
  readonly workspaceName: string;
  readonly role: PayoutReadRole;
  readonly access: PayoutReadAccess;
  readonly open: boolean;
  readonly onClose: () => void;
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
      const failure = await allowAccess(
        access,
        organisationId,
        {
          capabilities: [{ ...PAYOUT_READ, label: text.read }],
          grants: [
            {
              kind: "grant",
              capabilityId: PAYOUT_READ.capabilityId,
              holder: { role },
            },
          ],
        },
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
  }, [access, organisationId, role, onAllowed, language, text.read]);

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

function ignoreSelection(): void {}
