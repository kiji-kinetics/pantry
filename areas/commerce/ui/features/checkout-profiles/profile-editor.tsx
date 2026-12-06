import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import type { CheckoutProfileSummary } from "@kiji-kinetics/commerce-control-api/portal/checkout-profiles";
import {
  type BusyAction,
  type CheckoutProfilesAction,
  type ProfileDraft,
  type Readiness,
} from "./model";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CheckoutPaymentMethodRoute } from "@kiji-kinetics/commerce-contracts";
import type { CheckoutPaymentBinding } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { PaymentRoutesEditor } from "./payment-routes";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHECKOUT_MESSAGES, type CheckoutText } from "./checkout-messages";

type ProfileEditorAction = Variant<CheckoutProfilesAction, "replaceDraft">;

type ProfileEditorDispatch = React.Dispatch<ProfileEditorAction>;

type Choice = Readonly<{ value: string; label: string }>;

/** Each choice of a record of labels, in the order of the record. */
function choices(labels: Readonly<Record<string, string>>): readonly Choice[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

function renderChoice(choice: Choice): React.ReactNode {
  return (
    <Select.Item key={choice.value} value={choice.value}>
      {choice.label}
    </Select.Item>
  );
}

export function ProfileEditor(props: {
  readonly profile: CheckoutProfileSummary;
  readonly draft: ProfileDraft;
  readonly readiness: Readiness;
  readonly paymentBindings: readonly CheckoutPaymentBinding[];
  readonly canManage: boolean;
  readonly busy: BusyAction;
  readonly dispatch: ProfileEditorDispatch;
  readonly onSave: React.FormEventHandler<HTMLFormElement>;
}): React.ReactNode {
  const selected = props.profile;
  const editorDraft = props.draft;
  const readiness = props.readiness;
  const busy = props.busy;
  const all = useMessages(CHECKOUT_MESSAGES);
  const text = all.editor;
  const buyerKinds = choices({
    guest: all.guestCheckout,
    ...text.buyerKinds,
  });
  const requiredContacts = choices(text.contacts);
  const fulfillmentKinds = choices(text.fulfillmentKinds);
  const taxKinds = choices(text.taxKinds);

  return (
    <form className="checkout-profile-editor" onSubmit={props.onSave}>
      <fieldset
        disabled={
          !props.canManage ||
          selected.profile.lifecycle.state !== "draft" ||
          busy !== null
        }
      >
        <legend>{text.whereCustomersShop}</legend>
        <div className="checkout-profile-fields checkout-profile-fields-two">
          <label>
            <span>{all.profileName}</span>
            <input
              value={editorDraft.name}
              onChange={handleDraftNameChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{all.currency}</span>
            <input
              value={editorDraft.configuration.currencyPolicy.currency}
              onChange={handleCurrencyChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
              inputMode="text"
              maxLength={3}
              aria-describedby="checkout-currency-help"
              required
            />
            <small id="checkout-currency-help">{text.currencyHelp}</small>
          </label>
          <label>
            <span>{text.merchantDisplayName}</span>
            <input
              value={
                editorDraft.configuration.presentationPolicy.merchantDisplayName
              }
              onChange={handlePresentationChange.bind(
                null,
                "merchantDisplayName",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.locale}</span>
            <input
              value={editorDraft.configuration.presentationPolicy.locale}
              onChange={handlePresentationChange.bind(
                null,
                "locale",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.termsPolicy}</span>
            <input
              value={editorDraft.configuration.presentationPolicy.termsPolicyId}
              onChange={handlePresentationChange.bind(
                null,
                "termsPolicyId",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.privacyPolicy}</span>
            <input
              value={
                editorDraft.configuration.presentationPolicy.privacyPolicyId
              }
              onChange={handlePresentationChange.bind(
                null,
                "privacyPolicyId",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.supportContact}</span>
            <input
              value={
                editorDraft.configuration.presentationPolicy.supportContact
              }
              onChange={handlePresentationChange.bind(
                null,
                "supportContact",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
        </div>
      </fieldset>

      <fieldset
        disabled={
          !props.canManage ||
          selected.profile.lifecycle.state !== "draft" ||
          busy !== null
        }
      >
        <legend>{text.whoCanOrder}</legend>
        <div className="checkout-profile-fields checkout-profile-fields-three">
          <label>
            <span>{text.minimumLines}</span>
            <input
              type="number"
              min="1"
              value={editorDraft.configuration.cartPolicy.minimumLines}
              onChange={handleCartNumberChange.bind(
                null,
                "minimumLines",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.maximumLines}</span>
            <input
              type="number"
              min="1"
              value={editorDraft.configuration.cartPolicy.maximumLines}
              onChange={handleCartNumberChange.bind(
                null,
                "maximumLines",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.maximumQuantity}</span>
            <input
              type="number"
              min="1"
              value={editorDraft.configuration.cartPolicy.maximumTotalQuantity}
              onChange={handleCartNumberChange.bind(
                null,
                "maximumTotalQuantity",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.buyerAccess}</span>
            <Select.Root
              items={buyerKinds}
              value={editorDraft.configuration.buyerPolicy.kind}
              onValueChange={handleBuyerKindChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{buyerKinds.map(renderChoice)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            <span>{text.requiredContact}</span>
            <Select.Root
              items={requiredContacts}
              value={editorDraft.configuration.buyerPolicy.requiredContact}
              onValueChange={handleBuyerContactChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{requiredContacts.map(renderChoice)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            <span>{text.salesChannel}</span>
            <input
              value={editorDraft.configuration.pricingPolicy.salesChannelId}
              onChange={handleSalesChannelChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
        </div>
      </fieldset>

      <fieldset
        disabled={
          !props.canManage ||
          selected.profile.lifecycle.state !== "draft" ||
          busy !== null
        }
      >
        <legend>{text.howCustomersReceive}</legend>
        <div className="checkout-profile-fields checkout-profile-fields-two">
          <label>
            <span>{text.fulfillmentChoices}</span>
            <Select.Root
              items={fulfillmentKinds}
              value={editorDraft.configuration.fulfillmentPolicy.kind}
              onValueChange={handleFulfillmentKindChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{fulfillmentKinds.map(renderChoice)}</Select.Popup>
            </Select.Root>
          </label>
          {renderFulfillmentFields(text, editorDraft, props.dispatch)}
          <label>
            <span>{text.taxCalculation}</span>
            <Select.Root
              items={taxKinds}
              value={editorDraft.configuration.taxPolicy.kind}
              onValueChange={handleTaxKindChange.bind(
                null,
                editorDraft,
                props.dispatch,
              )}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{taxKinds.map(renderChoice)}</Select.Popup>
            </Select.Root>
          </label>
          {renderTaxFields(text, editorDraft, props.dispatch)}
        </div>
      </fieldset>

      <fieldset
        disabled={
          !props.canManage ||
          selected.profile.lifecycle.state !== "draft" ||
          busy !== null
        }
      >
        <legend>{text.paymentAndCare}</legend>
        <div className="checkout-payment-routes-field">
          <span>{all.paymentMethods}</span>
          <small>{text.paymentHelp}</small>
          <PaymentRoutesEditor
            configuration={editorDraft.configuration}
            bindings={props.paymentBindings}
            onChange={handlePaymentRoutesChange.bind(
              null,
              editorDraft,
              props.dispatch,
            )}
          />
        </div>
        <div className="checkout-profile-fields checkout-profile-fields-two">
          <label>
            <span>{text.cancellationPolicy}</span>
            <input
              value={
                editorDraft.configuration.afterSalePolicy.cancellationPolicyId
              }
              onChange={handleAfterSaleChange.bind(
                null,
                "cancellationPolicyId",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <label>
            <span>{text.refundPolicy}</span>
            <input
              value={editorDraft.configuration.afterSalePolicy.refundPolicyId}
              onChange={handleAfterSaleChange.bind(
                null,
                "refundPolicyId",
                editorDraft,
                props.dispatch,
              )}
              required
            />
          </label>
          <small>{all.refundGovernance}</small>
        </div>
      </fieldset>

      {selected.profile.lifecycle.state === "draft" && props.canManage ? (
        <div className="checkout-profile-editor-actions">
          <button
            type="submit"
            disabled={busy !== null || readiness.blockers.length > 0}
          >
            {text.save}
          </button>
          <span>{text.saveNote}</span>
        </div>
      ) : null}
    </form>
  );
}

function replaceDraft(
  dispatch: ProfileEditorDispatch,
  draft: ProfileDraft,
): void {
  dispatch({ kind: "replaceDraft", draft });
}

function handleDraftNameChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  replaceDraft(write, { ...draft, name: event.currentTarget.value });
}

function handleCurrencyChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const currency = event.currentTarget.value.toUpperCase();
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      currencyPolicy: { kind: "fixed", currency },
    },
  });
}

function handlePresentationChange(
  field:
    | "locale"
    | "merchantDisplayName"
    | "termsPolicyId"
    | "privacyPolicyId"
    | "supportContact",
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      presentationPolicy: {
        ...draft.configuration.presentationPolicy,
        [field]: event.currentTarget.value,
      },
    },
  });
}

function handleSalesChannelChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      pricingPolicy: {
        kind: "published_offers",
        salesChannelId: event.currentTarget.value,
      },
    },
  });
}

function handleCartNumberChange(
  field: "minimumLines" | "maximumLines" | "maximumTotalQuantity",
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      cartPolicy: {
        ...draft.configuration.cartPolicy,
        [field]: event.currentTarget.valueAsNumber,
      },
    },
  });
}

function handleBuyerKindChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  value: string | null,
): void {
  if (value === null) return;
  const requiredContact = draft.configuration.buyerPolicy.requiredContact;
  const buyerPolicy =
    value === "guest"
      ? { kind: "guest" as const, requiredContact }
      : {
          kind: "guest_or_account" as const,
          requiredContact,
          savedAddressPolicy: "enabled" as const,
        };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, buyerPolicy },
  });
}

function handleBuyerContactChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  value: string | null,
): void {
  if (value === null) return;
  const requiredContact =
    value === "email_and_phone_required"
      ? ("email_and_phone_required" as const)
      : ("email_required_phone_optional" as const);
  const buyerPolicy =
    draft.configuration.buyerPolicy.kind === "guest"
      ? { kind: "guest" as const, requiredContact }
      : { ...draft.configuration.buyerPolicy, requiredContact };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, buyerPolicy },
  });
}

function handleFulfillmentKindChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  value: string | null,
): void {
  if (value === null) return;
  const current = draft.configuration.fulfillmentPolicy;
  const pickupPolicyId =
    current.kind === "shipping_only" ? "" : current.pickupPolicyId;
  const shippingPolicyId =
    current.kind === "pickup_only" ? "" : current.shippingPolicyId;
  const fulfillmentPolicy =
    value === "pickup_only"
      ? { kind: "pickup_only" as const, pickupPolicyId }
      : value === "shipping_only"
        ? { kind: "shipping_only" as const, shippingPolicyId }
        : { kind: "buyer_choice" as const, pickupPolicyId, shippingPolicyId };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, fulfillmentPolicy },
  });
}

function handleFulfillmentReferenceChange(
  field: "pickupPolicyId" | "shippingPolicyId",
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const value = event.currentTarget.value;
  const current = draft.configuration.fulfillmentPolicy;
  const fulfillmentPolicy =
    current.kind === "pickup_only"
      ? { ...current, pickupPolicyId: value }
      : current.kind === "shipping_only"
        ? { ...current, shippingPolicyId: value }
        : field === "pickupPolicyId"
          ? { ...current, pickupPolicyId: value }
          : { ...current, shippingPolicyId: value };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, fulfillmentPolicy },
  });
}

function handleTaxKindChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  value: string | null,
): void {
  if (value === null) return;
  const current = draft.configuration.taxPolicy;
  const taxPolicy =
    value === "merchant_inclusive"
      ? {
          kind: "merchant_inclusive" as const,
          jurisdictionPolicyId:
            current.kind === "merchant_inclusive"
              ? current.jurisdictionPolicyId
              : "",
        }
      : {
          kind: "provider_quoted" as const,
          taxCapabilityId:
            current.kind === "provider_quoted" ? current.taxCapabilityId : "",
          registrationPolicyId:
            current.kind === "provider_quoted"
              ? current.registrationPolicyId
              : "",
        };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, taxPolicy },
  });
}

function handleTaxReferenceChange(
  field: "jurisdictionPolicyId" | "taxCapabilityId" | "registrationPolicyId",
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const current = draft.configuration.taxPolicy;
  const value = event.currentTarget.value;
  const taxPolicy =
    current.kind === "merchant_inclusive"
      ? { ...current, jurisdictionPolicyId: value }
      : field === "taxCapabilityId"
        ? { ...current, taxCapabilityId: value }
        : { ...current, registrationPolicyId: value };
  replaceDraft(write, {
    ...draft,
    configuration: { ...draft.configuration, taxPolicy },
  });
}

function handlePaymentRoutesChange(
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  routes: readonly CheckoutPaymentMethodRoute[],
): void {
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      paymentPolicy: { kind: "method_routes", routes: [...routes] },
    },
  });
}

function handleAfterSaleChange(
  field: "cancellationPolicyId" | "refundPolicyId",
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  replaceDraft(write, {
    ...draft,
    configuration: {
      ...draft.configuration,
      afterSalePolicy: {
        ...draft.configuration.afterSalePolicy,
        [field]: event.currentTarget.value,
      },
    },
  });
}

function renderFulfillmentFields(
  text: CheckoutText["editor"],
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
): React.ReactNode {
  const policy = draft.configuration.fulfillmentPolicy;
  return (
    <>
      {policy.kind === "shipping_only" ? null : (
        <label>
          <span>{text.pickupPolicy}</span>
          <input
            value={policy.pickupPolicyId}
            onChange={handleFulfillmentReferenceChange.bind(
              null,
              "pickupPolicyId",
              draft,
              write,
            )}
            required
          />
        </label>
      )}
      {policy.kind === "pickup_only" ? null : (
        <label>
          <span>{text.shippingPolicy}</span>
          <input
            value={policy.shippingPolicyId}
            onChange={handleFulfillmentReferenceChange.bind(
              null,
              "shippingPolicyId",
              draft,
              write,
            )}
            required
          />
        </label>
      )}
    </>
  );
}

function renderTaxFields(
  text: CheckoutText["editor"],
  draft: ProfileDraft,
  write: ProfileEditorDispatch,
): React.ReactNode {
  const policy = draft.configuration.taxPolicy;
  return policy.kind === "merchant_inclusive" ? (
    <label>
      <span>{text.jurisdictionPolicy}</span>
      <input
        value={policy.jurisdictionPolicyId}
        onChange={handleTaxReferenceChange.bind(
          null,
          "jurisdictionPolicyId",
          draft,
          write,
        )}
        required
      />
    </label>
  ) : (
    <>
      <label>
        <span>{text.taxCapability}</span>
        <input
          value={policy.taxCapabilityId}
          onChange={handleTaxReferenceChange.bind(
            null,
            "taxCapabilityId",
            draft,
            write,
          )}
          required
        />
      </label>
      <label>
        <span>{text.taxRegistrationPolicy}</span>
        <input
          value={policy.registrationPolicyId}
          onChange={handleTaxReferenceChange.bind(
            null,
            "registrationPolicyId",
            draft,
            write,
          )}
          required
        />
      </label>
    </>
  );
}
