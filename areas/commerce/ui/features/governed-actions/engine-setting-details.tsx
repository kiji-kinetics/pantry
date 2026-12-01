import React from "react";

import {
  webhookPreviousSecretText,
  webhookSecretNotice,
  webhookTopicsText,
  type WebhookChangeDetails as Webhook,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import {
  siteOriginsDifference,
  type SiteOriginsChangeDetails as Sites,
} from "@kiji-kinetics/control-api/portal/site-origins-change";
import "./engine-setting-details.css";

/** A webhook change, as the approval signs it (Plan 98). It holds no secret. */
export function WebhookChangeDetails(input: {
  readonly details: Webhook;
}): React.JSX.Element {
  const { change } = input.details;
  const notice = webhookSecretNotice(change);
  return (
    <>
      <dl className="action-change-facts engine-setting-facts">
        <div>
          <dt>Address</dt>
          <dd>
            <bdi>{change.url}</bdi>
          </dd>
        </div>
        <div>
          <dt>Events</dt>
          <dd>
            <bdi>{webhookTopicsText(change.topics)}</bdi>
          </dd>
        </div>
        {change.operation === "rotate_secret" ? (
          <div>
            <dt>Old secret</dt>
            <dd>{webhookPreviousSecretText(change.keepPreviousSecretHours)}</dd>
          </div>
        ) : null}
      </dl>
      {notice === null ? null : <p className="action-summary">{notice}</p>}
    </>
  );
}

/** The sites that the approval adds to a storefront and removes from it. */
export function SiteOriginsDetails(input: {
  readonly details: Sites;
}): React.JSX.Element {
  const { details } = input;
  const { added, removed } = siteOriginsDifference(details);
  return (
    <>
      <p className="action-summary">
        Sites that may show the checkout of <bdi>{details.storefrontId}</bdi>
      </p>
      <dl className="action-change-facts engine-setting-facts">
        {added.map((site) => (
          <div key={site}>
            <dt>Add</dt>
            <dd>
              <strong>
                <bdi>{site}</bdi>
              </strong>
            </dd>
          </div>
        ))}
        {removed.map((site) => (
          <div key={site}>
            <dt>Remove</dt>
            <dd>
              <bdi>{site}</bdi>
            </dd>
          </div>
        ))}
        <div>
          <dt>Sites after</dt>
          <dd>
            <bdi>
              {details.after.length === 0
                ? "Only Kiji's own pages"
                : details.after.join(", ")}
            </bdi>
          </dd>
        </div>
      </dl>
    </>
  );
}
