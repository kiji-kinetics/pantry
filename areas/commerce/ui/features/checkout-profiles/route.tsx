import {
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { Link } from "react-router";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";
import type { CheckoutProfileSummary } from "@kiji-kinetics/commerce-control-api/portal/checkout-profiles";
import {
  confirmReview,
  handleCreateSubmit,
  handleSaveSubmit,
  useCheckoutProfilesController,
  type CheckoutProfilesCommandContext,
} from "./controller";
import {
  activeStorefrontIds,
  activeReview,
  busyAction,
  isDraftProfileSummary,
  isPublishedProfileSummary,
  operationError,
  profileReadiness,
  profileDraftChanged,
  selectedProfile,
  type CheckoutProfilesAction,
} from "./model";
import { ProfileEditor } from "./profile-editor";
import { BuyingExperience } from "./buying-experience";
import { ProfileList } from "./profile-list";
import { ProfileLifecycle } from "./profile-lifecycle";
import { ProfileState } from "./profile-state";
import { ReviewPanel } from "./review-panel";
import "./styles.css";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHECKOUT_MESSAGES, type CheckoutText } from "./checkout-messages";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CheckoutPaymentBinding } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";

export function CheckoutProfilesRoute(props: {
  readonly organisationId: string;
  readonly canManage: boolean;
  readonly integrationsPath?: string | null;
  readonly mutate: CheckoutProfileMutationTransport;
}): React.ReactNode {
  const [settingsProfileId, setSettingsProfileId] = React.useState<
    string | null
  >(null);
  const text = useMessages(CHECKOUT_MESSAGES);
  const controller = useCheckoutProfilesController({
    organisationId: props.organisationId,
    mutate: props.mutate,
  });
  const state = controller.state;
  const error =
    state.kind === "loading" ||
    state.kind === "loadFailed" ||
    state.kind === "empty"
      ? null
      : operationError(state);
  const open =
    state.kind === "loading" ||
    state.kind === "loadFailed" ||
    state.kind === "empty"
      ? null
      : selectedProfile(state).profile;
  const unsaved =
    open !== null && "draft" in state && profileDraftChanged(state.draft, open);
  useSurfacePlace({ page: "checkout", unsaved });
  useSurfaceRecord(
    "checkout",
    open === null
      ? null
      : {
          kind: "checkout_profile",
          id: open.checkoutProfileId,
          label: open.name,
        },
  );
  const errorNotice = React.useRef<HTMLParagraphElement>(null);
  React.useLayoutEffect(focusCheckoutError.bind(null, errorNotice, error), [
    error,
  ]);

  if (state.kind === "loading") {
    return <PageSkeleton label={text.page.loading} />;
  }
  if (state.kind === "loadFailed") {
    return (
      <RecoverableError
        message={state.message}
        action={
          <button type="button" onClick={controller.reload}>
            {text.tryAgain}
          </button>
        }
      />
    );
  }
  if (state.kind === "empty") {
    return (
      <section className="checkout-profile-empty">
        <h2>{text.page.emptyTitle}</h2>
        <p>{text.page.emptyBody}</p>
        {props.integrationsPath == null ? null : (
          <Link
            className="checkout-profile-empty-action"
            to={props.integrationsPath}
          >
            {text.page.openIntegrations}
          </Link>
        )}
      </section>
    );
  }

  const selected = selectedProfile(state);
  const activeStorefronts = activeStorefrontIds(state.collection, selected);
  const editorDraft = state.draft;
  const paymentBindings = state.collection.paymentBindings;
  const readiness = profileReadiness(editorDraft, paymentBindings);
  const review = activeReview(state);
  const busy = busyAction(state);
  const settingsOpen = settingsProfileId === selected.profile.checkoutProfileId;

  return (
    <section
      className="checkout-profile-workspace"
      aria-label={text.page.label}
    >
      <div className="checkout-profile-detail">
        <header className="checkout-profile-detail-header">
          <div className="checkout-profile-title-line">
            <h2>{selected.profile.name}</h2>
            <ProfileState state={selected.profile.lifecycle.state} />
            {unsaved ? (
              <span className="checkout-blocked">{text.page.unsaved}</span>
            ) : null}
            <span className="checkout-profile-live">
              {activeStorefrontSummary(text, activeStorefronts)}
            </span>
          </div>
          <button
            type="button"
            className="checkout-settings-toggle"
            aria-expanded={settingsOpen}
            aria-controls="checkout-settings-form"
            onClick={setSettingsProfileId.bind(
              null,
              settingsOpen ? null : selected.profile.checkoutProfileId,
            )}
          >
            {settingsOpen
              ? text.page.hideSettings
              : selected.profile.lifecycle.state === "draft" && props.canManage
                ? text.page.editSettings
                : text.page.viewSettings}
          </button>
        </header>

        {error === null ? null : (
          <p
            ref={errorNotice}
            className="checkout-profile-error"
            role="alert"
            tabIndex={-1}
          >
            {error}
          </p>
        )}
        {selected.profile.lifecycle.state === "retired" ? (
          <p className="checkout-profile-locked-note">
            {text.page.retiredNote}
          </p>
        ) : null}

        <BuyingExperience
          configuration={editorDraft.configuration}
          paymentBindings={paymentBindings}
          isDraft={selected.profile.lifecycle.state === "draft"}
          unsaved={unsaved}
        />

        <div id="checkout-settings-form" hidden={!settingsOpen}>
          <ProfileEditor
            profile={selected}
            draft={editorDraft}
            readiness={readiness}
            paymentBindings={paymentBindings}
            canManage={props.canManage}
            busy={busy}
            dispatch={controller.context.dispatch}
            onSave={submitSave.bind(
              null,
              controller.context,
              selected,
              editorDraft,
              paymentBindings,
            )}
          />
        </div>

        <ProfileLifecycle
          collection={state.collection}
          profile={selected}
          draft={editorDraft}
          readiness={readiness}
          activationStorefrontId={state.activationStorefrontId}
          canManage={props.canManage}
          busy={busy !== null}
          dispatch={controller.context.dispatch}
        />

        {review === null ? null : (
          <ReviewPanel
            review={review}
            paymentBindings={paymentBindings}
            busy={busy !== null}
            onClose={closeReview.bind(null, controller.context.dispatch)}
            onConfirm={confirmReview.bind(null, controller.context, review)}
          />
        )}
      </div>
      <ProfileList
        collection={state.collection}
        selectedProfileId={selected.profile.checkoutProfileId}
        createForm={state.createForm}
        canCreate={
          props.canManage && selected.profile.lifecycle.state === "published"
        }
        busy={busy !== null}
        dispatch={controller.context.dispatch}
        onCreate={submitCreate.bind(
          null,
          controller.context,
          selected,
          state.createForm,
          paymentBindings,
        )}
      />
    </section>
  );
}

function focusCheckoutError(
  notice: React.RefObject<HTMLParagraphElement | null>,
  message: string | null,
): void {
  if (message === null) return;
  notice.current?.focus({ preventScroll: true });
  notice.current?.scrollIntoView({ block: "center", behavior: "auto" });
}

function activeStorefrontSummary(
  text: CheckoutText,
  activeStorefronts: readonly string[],
): string {
  if (activeStorefronts.length === 0) return text.page.notLive;
  return text.page.liveOn(activeStorefronts.length);
}

function closeReview(dispatch: React.Dispatch<CheckoutProfilesAction>): void {
  dispatch({ kind: "closeReview" });
}

function submitCreate(
  context: CheckoutProfilesCommandContext,
  profile: CheckoutProfileSummary,
  form: Variant<import("./model").CheckoutProfilesState, "ready">["createForm"],
  paymentBindings: readonly CheckoutPaymentBinding[],
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  if (!isPublishedProfileSummary(profile)) {
    event.preventDefault();
    return Promise.resolve();
  }
  return handleCreateSubmit(
    context,
    {
      source: profile,
      checkoutProfileId: form.checkoutProfileId,
      name: form.name,
      paymentBindings,
    },
    event,
  );
}

function submitSave(
  context: CheckoutProfilesCommandContext,
  profile: CheckoutProfileSummary,
  draft: import("./model").ProfileDraft,
  paymentBindings: readonly CheckoutPaymentBinding[],
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  if (!isDraftProfileSummary(profile)) {
    event.preventDefault();
    return Promise.resolve();
  }
  return handleSaveSubmit(
    context,
    { source: profile, draft, paymentBindings },
    event,
  );
}
