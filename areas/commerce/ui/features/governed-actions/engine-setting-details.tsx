import React from "react";

import type { WebhookChangeDetails as Webhook } from "@kiji-kinetics/control-api/portal/webhook-change";
import {
  siteOriginsDifference,
  type SiteOriginsChangeDetails as Sites,
} from "@kiji-kinetics/control-api/portal/site-origins-change";
import { useMessages } from "@kiji-kinetics/ui/language";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";
import "./engine-setting-details.css";

/** A webhook change, as the approval signs it (Plan 98). It holds no secret. */
export function WebhookChangeDetails(input: {
  readonly details: Webhook;
}): React.JSX.Element {
  const text = useMessages(GOVERNED_ACTION_MESSAGES).webhook;
  const { change } = input.details;
  const notice = text.secretNotice(change);
  return (
    <>
      <dl className="action-change-facts engine-setting-facts">
        <div>
          <dt>{text.address}</dt>
          <dd>
            <bdi>{change.url}</bdi>
          </dd>
        </div>
        <div>
          <dt>{text.events}</dt>
          <dd>
            <bdi>{text.topics(change.topics)}</bdi>
          </dd>
        </div>
        {change.operation === "rotate_secret" ? (
          <div>
            <dt>{text.oldSecret}</dt>
            <dd>{text.previousSecret(change.keepPreviousSecretHours)}</dd>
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
  const text = useMessages(GOVERNED_ACTION_MESSAGES).sites;
  const { details } = input;
  const { added, removed } = siteOriginsDifference(details);
  return (
    <>
      <p className="action-summary">
        {text.heading(<bdi>{details.storefrontId}</bdi>)}
      </p>
      <dl className="action-change-facts engine-setting-facts">
        {added.map((site) => (
          <div key={site}>
            <dt>{text.add}</dt>
            <dd>
              <strong>
                <bdi>{site}</bdi>
              </strong>
            </dd>
          </div>
        ))}
        {removed.map((site) => (
          <div key={site}>
            <dt>{text.remove}</dt>
            <dd>
              <bdi>{site}</bdi>
            </dd>
          </div>
        ))}
        <div>
          <dt>{text.after}</dt>
          <dd>
            <bdi>
              {details.after.length === 0
                ? text.onlyKiji
                : details.after.join(", ")}
            </bdi>
          </dd>
        </div>
      </dl>
    </>
  );
}
