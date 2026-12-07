import React from "react";
import type { OrganisationListItem } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import { ShopOpenGlance } from "@kiji-kinetics/area-cafe/ui/shop-open-glance";
import { SalesGlance } from "@kiji-kinetics/area-commerce/ui/sales-glance";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { readWaitingApprovals } from "./pages/home-attention";

/*
 * One line for each shop on the Organisations page: if it is open (the Café
 * area), what it sold today (the Commerce area), and how many approvals wait
 * (Today). Each part reads its fact one time when the page opens, as its own
 * page would, and writes nothing. A fact that the person may not read is not
 * on the line.
 */

const MESSAGES = defineMessages({
  en: {
    approvalsWait: (count: number) =>
      count === 1 ? "1 approval waits" : `${count} approvals wait`,
  },
  ja: {
    approvalsWait: (count) => `承認待ちが${count}件`,
  },
});

/** The line of one Organisation on the Organisations page. */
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

/**
 * The line itself: the facts of the areas in their order, and the approvals
 * that wait; null for approvals that are not read.
 */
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
