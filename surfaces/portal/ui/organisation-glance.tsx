import React from "react";
import type { OrganisationListItem } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import { ShopOpenGlance } from "@kiji-kinetics/area-cafe/ui/shop-open-glance";
import { SalesGlance } from "@kiji-kinetics/area-commerce/ui/sales-glance";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { readWaitingApprovals } from "./pages/home-attention";

const MESSAGES = defineMessages({
  en: {
    approvalsWait: (count: number) =>
      count === 1 ? "1 approval waits" : `${count} approvals wait`,
  },
  ja: {
    approvalsWait: (count) => `承認待ちが${count}件`,
  },
});

export function renderOrganisationGlance(
  organisation: OrganisationListItem,
): React.ReactNode {
  return <OrganisationGlance organisationId={organisation.organisationId} />;
}

function OrganisationGlance(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const { read } = useLatestRead(
    React.useCallback(
      () => readWaitingApprovals(organisationId),
      [organisationId],
    ),
  );
  return (
    <OrganisationGlanceLine
      open={<ShopOpenGlance organisationId={organisationId} now={Date.now()} />}
      sales={<SalesGlance organisationId={organisationId} />}
      approvals={read.kind === "ready" ? read.value : null}
    />
  );
}

export function OrganisationGlanceLine(
  props: Readonly<{
    open: React.ReactNode;
    sales: React.ReactNode;
    approvals: number | null;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <span className="organisation-glance">
      {props.open}
      {props.sales}
      {props.approvals === null || props.approvals === 0 ? null : (
        <span className="organisation-glance-waiting">
          {messages.approvalsWait(props.approvals)}
        </span>
      )}
    </span>
  );
}
