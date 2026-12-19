// The checkout builder (Plan 170 phase 3): the owner sets the look and the
// help of the checkout page beside a live preview, and publishes it. The
// design is a part of the checkout profile, so a publish makes a new profile
// from the live one, as the Checkout page does.
import React from "react";
import { toast } from "sonner";
import {
  DEFAULT_CHECKOUT_DESIGN,
  changedDesignFields,
  isCheckoutAccent,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";
import { Button, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import { Select } from "@kiji-kinetics/ui/select";
import { Switch } from "@kiji-kinetics/ui/toggle-switch";
import { useLatestRead } from "@kiji-kinetics/ui/use-latest-read";
import { useMutation } from "@kiji-kinetics/ui/use-mutation";

import {
  isPublishedSummary,
  publishCheckoutDesign,
  readCheckoutProfiles,
  type CheckoutProfileCollection,
  type PublishedCheckoutProfileSummary,
} from "../checkout-profiles/api";
import { BUILDER_MESSAGES } from "./builder-messages";
import { CheckoutPreview } from "./preview";
import "./builder.css";

type BuilderProps = Readonly<{
  organisationId: string;
  canManage: boolean;
  mutate: CheckoutProfileMutationTransport;
  /** The shop's order page, which shows the preview; null: it has none. */
  shopUrl: string | null;
}>;

/** A storefront with the profile that its checkout uses now. */
type LiveCheckout = Readonly<{
  storefrontId: string;
  profile: PublishedCheckoutProfileSummary;
}>;

export function CheckoutBuilder(props: BuilderProps): React.ReactNode {
  const text = useMessages(BUILDER_MESSAGES);
  const { organisationId } = props;
  const readProfiles = React.useCallback(
    () => readCheckoutProfiles(organisationId),
    [organisationId],
  );
  const { read: state, reload } = useLatestRead(readProfiles);
  const [chosen, setChosen] = React.useState<string | null>(null);
  if (state.kind === "loading") return <PageSkeleton label={text.loading} />;
  if (state.kind === "failed")
    return (
      <RecoverableError
        message={text.unavailable}
        action={<Button onClick={() => void reload()}>{text.tryAgain}</Button>}
      />
    );
  const checkouts = liveCheckouts(state.value);
  const live =
    checkouts.find(({ storefrontId }) => storefrontId === chosen) ??
    checkouts[0];
  if (live === undefined)
    return <p className="checkout-builder-empty">{text.noCheckout}</p>;
  const shops = checkouts.map(({ storefrontId, profile }) => ({
    value: storefrontId,
    label: profile.profile.configuration.presentationPolicy.merchantDisplayName,
  }));
  return (
    <div className="checkout-builder">
      {shops.length === 1 ? null : (
        <div className="checkout-builder-row">
          <span>{text.shop}</span>
          <Select.Root
            items={shops}
            value={live.storefrontId}
            onValueChange={(next) => setChosen(next)}
          >
            <Select.Trigger aria-label={text.shop}>
              <Select.Value />
            </Select.Trigger>
            <Select.ItemsPopup items={shops} />
          </Select.Root>
        </div>
      )}
      <DesignEditor
        key={`${live.storefrontId}:${live.profile.configurationDigest}`}
        {...props}
        live={live}
        paymentBindings={state.value.paymentBindings}
        onPublished={reload}
      />
    </div>
  );
}

/** The checkouts that are live, the pickup shop first: the preview shows it. */
function liveCheckouts(
  collection: CheckoutProfileCollection,
): readonly LiveCheckout[] {
  return collection.activations
    .flatMap((activation) => {
      const profile = collection.profiles.find(
        (candidate) =>
          candidate.profile.checkoutProfileId ===
            activation.checkoutProfileId &&
          candidate.profile.revision === activation.checkoutProfileRevision,
      );
      return profile !== undefined && isPublishedSummary(profile)
        ? [{ storefrontId: activation.storefrontId, profile }]
        : [];
    })
    .sort((left, right) => Number(shipsOnly(left)) - Number(shipsOnly(right)));
}

function shipsOnly({ profile }: LiveCheckout): boolean {
  return (
    profile.profile.configuration.fulfillmentPolicy.kind === "shipping_only"
  );
}

const ACCENTS = [
  "#1a1a1a",
  "#1f5fd6",
  "#a23b2a",
  "#2f6b4f",
  "#8a6420",
] as const;

function DesignEditor(
  props: BuilderProps &
    Readonly<{
      live: LiveCheckout;
      paymentBindings: CheckoutProfileCollection["paymentBindings"];
      onPublished: () => Promise<void>;
    }>,
): React.ReactNode {
  const text = useMessages(BUILDER_MESSAGES);
  const { live, organisationId, mutate, paymentBindings } = props;
  const saved =
    live.profile.profile.configuration.presentationPolicy.design ??
    DEFAULT_CHECKOUT_DESIGN;
  const [design, setDesign] = React.useState<CheckoutDesign>(saved);
  // One id for one design, so that a retry goes on from the last step.
  const attempt = React.useRef<Readonly<{ design: string; id: string }>>(null);
  const publish = useMutation<"design", CheckoutDesign, void>((next) => {
    const key = JSON.stringify(next);
    if (attempt.current?.design !== key)
      attempt.current = {
        design: key,
        id: `checkout_design_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`,
      };
    return publishCheckoutDesign(
      organisationId,
      {
        storefrontId: live.storefrontId,
        source: live.profile,
        design: next,
        checkoutProfileId: attempt.current.id,
        paymentBindings,
      },
      mutate,
    );
  });
  const disabled = !props.canManage || publish.busy;
  const set = (change: Partial<CheckoutDesign>): void => {
    publish.reset("design");
    setDesign((current) => ({ ...current, ...change }));
  };
  const changes = changedDesignFields(saved, design).length;
  const accentFits =
    design.accentColor === null || isCheckoutAccent(design.accentColor);
  const submit = async (): Promise<void> => {
    const outcome = await publish.run("design", design);
    if (outcome.kind !== "done") return;
    toast.success(text.published);
    await props.onPublished();
  };
  return (
    <>
      <div className="checkout-builder-settings">
        <fieldset disabled={disabled}>
          <legend>{text.branding}</legend>
          <div className="checkout-builder-field">
            <span>{text.accent}</span>
            <div className="checkout-builder-accents">
              <AccentChoice
                label={text.shopColour}
                color={null}
                chosen={design.accentColor === null}
                onChoose={() => set({ accentColor: null })}
              />
              {ACCENTS.map((color) => (
                <AccentChoice
                  key={color}
                  label={color}
                  color={color}
                  chosen={design.accentColor === color}
                  onChoose={() => set({ accentColor: color })}
                />
              ))}
              <input
                type="color"
                aria-label={text.customColour}
                aria-describedby={
                  accentFits ? undefined : "checkout-builder-accent-error"
                }
                value={design.accentColor ?? "#1a1a1a"}
                onChange={(event) =>
                  set({ accentColor: event.currentTarget.value.toLowerCase() })
                }
              />
            </div>
            {accentFits ? null : (
              <p
                className="checkout-builder-error"
                id="checkout-builder-accent-error"
                role="alert"
              >
                {text.accentTooLight}
              </p>
            )}
          </div>
          <div className="checkout-builder-field">
            <span>{text.corners}</span>
            <SegmentedChoice
              label={text.corners}
              value={design.corners}
              options={(["square", "soft", "round"] as const).map((value) => ({
                value,
                label: text[value],
              }))}
              onChange={(corners) => set({ corners })}
            />
          </div>
          <div className="checkout-builder-field">
            <span>{text.font}</span>
            <SegmentedChoice
              label={text.font}
              value={design.font}
              options={(["sans", "serif", "rounded"] as const).map((value) => ({
                value,
                label: text[value],
              }))}
              onChange={(font) => set({ font })}
            />
          </div>
        </fieldset>
        <fieldset disabled={disabled}>
          <legend>{text.order}</legend>
          <SwitchRow
            label={text.orderPictures}
            checked={design.orderPictures}
            disabled={disabled}
            onChange={(orderPictures) => set({ orderPictures })}
          />
          <SwitchRow
            label={text.discountCode}
            checked={design.discountCode}
            disabled={disabled}
            onChange={(discountCode) => set({ discountCode })}
          />
        </fieldset>
        <fieldset disabled={disabled}>
          <legend>{text.address}</legend>
          <SwitchRow
            label={text.postalCodeFill}
            checked={design.postalCodeFill}
            disabled={disabled}
            onChange={(postalCodeFill) => set({ postalCodeFill })}
          />
          <div className="checkout-builder-field">
            <span>{text.addressProblem}</span>
            <SegmentedChoice
              label={text.addressProblem}
              value={design.addressProblem}
              options={(["ignore", "warn", "block"] as const).map((value) => ({
                value,
                label: text[value],
              }))}
              onChange={(addressProblem) => set({ addressProblem })}
            />
          </div>
        </fieldset>
        <fieldset disabled={disabled}>
          <legend>{text.thankYou}</legend>
          <SwitchRow
            label={text.trackButton}
            checked={design.trackButton}
            disabled={disabled}
            onChange={(trackButton) => set({ trackButton })}
          />
        </fieldset>
      </div>
      <div className="checkout-builder-result">
        <div className="checkout-builder-actions">
          <span role="status">{text.changes(changes)}</span>
          <Button
            disabled={
              disabled ||
              changedDesignFields(DEFAULT_CHECKOUT_DESIGN, design).length === 0
            }
            onClick={() => set(DEFAULT_CHECKOUT_DESIGN)}
          >
            {text.reset}
          </Button>
          <Button
            variant="primary"
            disabled={disabled || changes === 0 || !accentFits}
            onClick={() => void submit()}
          >
            {publish.busy ? text.publishing : text.publish}
          </Button>
        </div>
        {publish.state("design").kind === "failed" ? (
          <p className="checkout-builder-error" role="alert">
            {text.failed}
          </p>
        ) : null}
        {props.canManage ? null : <p>{text.readOnly}</p>}
        <CheckoutPreview
          shopUrl={props.shopUrl}
          design={accentFits ? design : { ...design, accentColor: null }}
        />
      </div>
    </>
  );
}

function AccentChoice(
  props: Readonly<{
    label: string;
    color: string | null;
    chosen: boolean;
    onChoose: () => void;
  }>,
): React.ReactNode {
  return (
    <button
      type="button"
      className="checkout-builder-accent"
      aria-label={props.label}
      aria-pressed={props.chosen}
      title={props.label}
      style={props.color === null ? undefined : { background: props.color }}
      onClick={props.onChoose}
    />
  );
}

function SwitchRow(
  props: Readonly<{
    label: string;
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
  }>,
): React.ReactNode {
  const id = React.useId();
  return (
    <div className="checkout-builder-row">
      <span id={id}>{props.label}</span>
      <Switch
        aria-labelledby={id}
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={props.onChange}
      />
    </div>
  );
}
