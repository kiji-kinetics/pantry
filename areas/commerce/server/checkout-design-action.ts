import {
  DEFAULT_CHECKOUT_DESIGN,
  changedDesignFields,
  parseCheckoutDesign,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { ChangeCheckoutDesignAction } from "@kiji-kinetics/area-commerce-contract/server/action-requests";

import {
  CheckoutChangeRequestError,
  parseCheckoutChange,
  readCheckoutToChange,
  runCheckoutProfileChange,
  type CheckoutChangeRun,
} from "./checkout-profile-change";
import {
  definitionActionPath,
  parseDefinitionActionPath,
} from "./definition-path";
import type { EngineChangeOutcome } from "./engine-receipt";

export const CHECKOUT_DESIGN_CHANGE_VERB = "commerce.checkout.change_design";

export type CheckoutDesignChangeRequest = Readonly<{
  storefrontId: string | null;
  change: Readonly<Record<string, unknown>>;
}>;

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

export function parseChangeCheckoutDesignAction(
  raw: Record<string, unknown>,
): Result<ChangeCheckoutDesignAction, ParseError> {
  const change = parseCheckoutChange(raw, (design) => {
    const parsed = parseCheckoutDesign(design);
    return parsed.ok ? parsed.value : null;
  });
  return change.ok
    ? { ok: true, value: { kind: "change_checkout_design", ...change.value } }
    : change;
}

function checkoutDesignPathname(action: ChangeCheckoutDesignAction): string {
  return `/checkout-design/${encodeURIComponent(action.storefrontId)}`;
}

export function checkoutDesignActionPath(
  action: ChangeCheckoutDesignAction,
): string {
  return definitionActionPath(checkoutDesignPathname(action), action);
}

export function parseCheckoutDesignActionPath(
  verb: string,
  url: URL,
): Result<ChangeCheckoutDesignAction, ParseError> | null {
  return verb === CHECKOUT_DESIGN_CHANGE_VERB
    ? parseDefinitionActionPath(
        url,
        "change_checkout_design",
        parseChangeCheckoutDesignAction,
        checkoutDesignPathname,
      )
    : null;
}

export async function planCheckoutDesignChange(
  client: CommerceAdminClient,
  merchantId: string,
  request: CheckoutDesignChangeRequest,
): Promise<ChangeCheckoutDesignAction> {
  const { target, profile } = await readCheckoutToChange(
    client,
    merchantId,
    request.storefrontId,
  );
  const before: CheckoutDesign =
    profile.configuration.presentationPolicy.design ?? DEFAULT_CHECKOUT_DESIGN;
  const after = parseCheckoutDesign({ ...before, ...request.change });
  if (!after.ok)
    throw new CheckoutChangeRequestError(
      after.field === "design.accentColor"
        ? "accentColor must be #rrggbb in small letters, and dark enough for white text (a contrast of 4.5:1). Choose a darker colour, or null for the shop's own."
        : `${after.field} has a value that the checkout page does not have.`,
    );
  if (changedDesignFields(before, after.value).length === 0)
    throw new CheckoutChangeRequestError(
      "The checkout already has that design. Nothing needs approval.",
    );
  return {
    kind: "change_checkout_design",
    ...target,
    before,
    after: after.value,
  };
}

export function runCheckoutDesignChange(
  client: CommerceAdminClient,
  action: ChangeCheckoutDesignAction,
  run: CheckoutChangeRun,
): Promise<EngineChangeOutcome> {
  return runCheckoutProfileChange(client, {
    ...run,
    target: action,
    idPrefix: "checkout_design",
    change: (configuration) => ({
      ...configuration,
      presentationPolicy: {
        ...configuration.presentationPolicy,
        design: action.after,
      },
    }),
  });
}
