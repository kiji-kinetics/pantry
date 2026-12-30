import * as React from "react";
import {
  cancelDialog,
  DialogHeading,
  isBackdropClick,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import { formatOfferPrice } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import type {
  OfferPriceAllowanceView,
  PricedOffer,
} from "@kiji-kinetics/control-api/portal/price-allowance";
import {
  ALLOWANCE_ROUTE_MESSAGES,
  readOfferPriceAllowance,
  readPricedOffers,
  type Fetcher,
  type OfferPriceAllowanceTransport,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/price-allowance-transport";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const MESSAGES = defineMessages({
  en: {
    unavailable: "The allowance for this offer is unavailable.",
    edit: "Edit allowance",
    set: "Set allowance",
    formLabel: (variant: string) => `Price allowance for ${variant}`,
    movement: "Allowed movement (basis points)",
    movementFor: (variant: string) =>
      `Allowed movement (basis points) for ${variant}`,
    example: "e.g. 500 for 5%",
    help: "100 basis points = 1%. For example, 500 allows a 5% movement from the reference price.",
    saving: "Saving allowance…",
    save: "Save allowance",
    withdraw: "Withdraw allowance",
    saved: "Allowance saved.",
    outOfRange: "Enter an allowance between 1 and 10000 basis points.",
    none: (current: string) =>
      `${current}. No allowance, so the price cannot be changed automatically.`,
    range: (current: string, low: string, high: string, reference: string) =>
      `${current}. Allowed between ${low} and ${high}, measured from ${reference}.`,
    title: "Price allowances",
    intro:
      "Set how far prices can change automatically. 100 basis points = 1%.",
    loading: "Loading price allowances.",
    noOffers: "No offer is listed yet, so none has a price to govern.",
  },
  ja: {
    unavailable: "この販売条件の許容範囲を利用できません。",
    edit: "許容範囲を編集",
    set: "許容範囲を設定",
    formLabel: (variant) => `${variant}の価格の許容範囲`,
    movement: "許容する変動幅（ベーシスポイント）",
    movementFor: (variant) => `${variant}の許容する変動幅（ベーシスポイント）`,
    example: "例：5%なら500",
    help: "100ベーシスポイントは1%です。たとえば500なら、基準価格から5%までの変動を許容します。",
    saving: "許容範囲を保存中…",
    save: "許容範囲を保存",
    withdraw: "許容範囲を取り消す",
    saved: "許容範囲を保存しました。",
    outOfRange: "許容範囲は1〜10000ベーシスポイントで入力してください。",
    none: (current) =>
      `${current}。許容範囲がないため、価格は自動で変更できません。`,
    range: (current, low, high, reference) =>
      `${current}。${reference}を基準に、${low}〜${high}の範囲で変更できます。`,
    title: "価格の許容範囲",
    intro:
      "価格を自動で変更できる幅を設定します。100ベーシスポイントは1%です。",
    loading: "価格の許容範囲を読み込み中です。",
    noOffers: "掲載中の販売条件がないため、管理する価格はありません。",
  },
});

type AllowanceControlState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "saving" }>
  | Readonly<{ kind: "saved" }>
  | Readonly<{ kind: "failed"; message: string }>;

export function OfferPriceAllowanceControl(
  props: Readonly<{
    organisationId: string;
    offer: PricedOffer;
    view: OfferPriceAllowanceView | null;
    canConfigure: boolean;
    transport: OfferPriceAllowanceTransport | undefined;
    busy: boolean;
    onApplied?: () => void;
  }>,
): React.ReactNode {
  const [state, setState] = React.useState<AllowanceControlState>({
    kind: "idle",
  });
  const view = props.view;
  const [open, setOpen] = React.useState(false);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const text = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  React.useEffect(syncDialog.bind(null, dialog, open), [open]);

  if (view === null) {
    return <p className="commerce-empty">{text.unavailable}</p>;
  }

  const summary = allowanceSummary(view);
  if (!props.canConfigure || props.transport === undefined) {
    return <p className="commerce-allowance-summary">{summary}</p>;
  }

  const transport = props.transport;
  const disabled = props.busy || state.kind === "saving";
  const close = setOpen.bind(null, false);
  const title = view.policy.kind === "enabled" ? text.edit : text.set;
  return (
    <div className="commerce-allowance">
      <p className="commerce-allowance-summary">{summary}</p>
      <button
        type="button"
        className="secondary"
        onClick={setOpen.bind(null, true)}
        disabled={disabled}
      >
        {title}
      </button>
      <dialog
        ref={dialog}
        className="access35-dialog commerce-allowance-dialog"
        aria-labelledby={titleId}
        onCancel={cancelDialog.bind(null, close)}
        onClick={dismissAllowanceBackdrop.bind(null, close)}
      >
        <form
          aria-label={text.formLabel(
            allowanceVariantLabel(props.offer.variantId),
          )}
          className="commerce-allowance-form"
          key={`${props.offer.offerId}-${view.policy.revision}`}
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void submitAllowance({
              transport,
              organisationId: props.organisationId,
              offerId: props.offer.offerId,
              view,
              movement: Number(form.get("maxMovementBps")),
              setState,
              onApplied: props.onApplied,
            });
          }}
        >
          <DialogHeading id={titleId} title={title} close={close} />
          <p className="commerce-allowance-dialog-product">
            {allowanceVariantLabel(props.offer.variantId)}
          </p>
          <p>{summary}</p>
          <label>
            <span>{text.movement}</span>
            <input
              aria-label={text.movementFor(
                allowanceVariantLabel(props.offer.variantId),
              )}
              placeholder={text.example}
              name="maxMovementBps"
              type="number"
              min={1}
              max={10_000}
              required
              disabled={disabled}
              defaultValue={
                view.policy.kind === "enabled"
                  ? String(view.policy.maxMovementBps)
                  : ""
              }
            />
          </label>
          <p className="commerce-allowance-help">{text.help}</p>
          <div className="commerce-allowance-dialog-actions">
            <button type="button" className="secondary" onClick={close}>
              {common.cancel}
            </button>
            <button type="submit" disabled={disabled}>
              {state.kind === "saving" ? text.saving : text.save}
            </button>
            {view.policy.kind === "enabled" ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  void withdrawAllowance({
                    transport,
                    organisationId: props.organisationId,
                    offerId: props.offer.offerId,
                    view,
                    setState,
                    onApplied: props.onApplied,
                  });
                }}
              >
                {text.withdraw}
              </button>
            ) : null}
          </div>
          {state.kind === "failed" ? (
            <p role="alert" className="form-error">
              {state.message}
            </p>
          ) : null}
          {state.kind === "saved" ? <p role="status">{text.saved}</p> : null}
        </form>
      </dialog>
    </div>
  );
}

function dismissAllowanceBackdrop(
  close: () => void,
  event: React.MouseEvent<HTMLDialogElement>,
): void {
  if (isBackdropClick(event)) close();
}

type AllowanceWrite = Readonly<{
  transport: OfferPriceAllowanceTransport;
  organisationId: string;
  offerId: string;
  view: OfferPriceAllowanceView;
  setState: (state: AllowanceControlState) => void;
  onApplied: (() => void) | undefined;
}>;

export async function submitAllowance(
  input: AllowanceWrite & Readonly<{ movement: number }>,
): Promise<void> {
  const { movement, view } = input;
  if (!Number.isSafeInteger(movement) || movement <= 0 || movement > 10_000) {
    input.setState({
      kind: "failed",
      message: MESSAGES[portalLanguage()].outOfRange,
    });
    return;
  }
  input.setState({ kind: "saving" });
  try {
    await input.transport.save(input.organisationId, input.offerId, {
      expectedRevision:
        view.policy.kind === "disabled" && view.policy.revision === 0
          ? null
          : view.policy.revision,
      maxMovementBps: movement,
      expectedOfferRevision: view.currentOfferRevision,
    });
    input.setState({ kind: "saved" });
    input.onApplied?.();
  } catch (error: unknown) {
    input.setState({ kind: "failed", message: allowanceErrorMessage(error) });
  }
}

export async function withdrawAllowance(input: AllowanceWrite): Promise<void> {
  input.setState({ kind: "saving" });
  try {
    await input.transport.withdraw(
      input.organisationId,
      input.offerId,
      input.view.policy.revision,
    );
    input.setState({ kind: "saved" });
    input.onApplied?.();
  } catch (error: unknown) {
    input.setState({ kind: "failed", message: allowanceErrorMessage(error) });
  }
}

export function mergeRefreshedView(
  current: OfferPriceAllowanceSectionState,
  offerId: string,
  view: OfferPriceAllowanceView,
): OfferPriceAllowanceSectionState {
  return current.kind === "ready"
    ? { ...current, views: { ...current.views, [offerId]: view } }
    : current;
}

export function allowanceSummary(view: OfferPriceAllowanceView): string {
  const language = portalLanguage();
  const text = MESSAGES[language];
  const price = (minor: number) =>
    formatOfferPrice(minor, view.currency, language);
  const current = price(view.currentPriceMinor);
  if (view.policy.kind === "disabled" || view.allowedRange === null) {
    return text.none(current);
  }
  return text.range(
    current,
    price(view.allowedRange.minimumMinor),
    price(view.allowedRange.maximumMinor),
    price(view.policy.referencePriceMinor),
  );
}

function allowanceErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0
    ? error.message
    : ALLOWANCE_ROUTE_MESSAGES[portalLanguage()].notSaved;
}

type OfferPriceAllowanceSectionState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      offers: readonly PricedOffer[];
      views: Readonly<Record<string, OfferPriceAllowanceView>>;
    }>;

export function OfferPriceAllowanceSection(
  props: Readonly<{
    organisationId: string;
    canConfigure: boolean;
    transport: OfferPriceAllowanceTransport | undefined;
    fetcher?: Fetcher;
  }>,
): React.ReactNode {
  const [state, setState] = React.useState<OfferPriceAllowanceSectionState>({
    kind: "loading",
  });
  const { organisationId, fetcher } = props;
  const text = useMessages(MESSAGES);

  React.useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const offers = await readPricedOffers(organisationId, fetcher);
        const views = await Promise.all(
          offers.map(
            async (offer) =>
              [
                offer.offerId,
                await readOfferPriceAllowance(
                  organisationId,
                  offer.offerId,
                  fetcher,
                ),
              ] as const,
          ),
        );
        if (live) {
          setState({ kind: "ready", offers, views: Object.fromEntries(views) });
        }
      } catch (error) {
        if (live)
          setState({ kind: "failed", message: allowanceErrorMessage(error) });
      }
    })();
    return () => {
      live = false;
    };
  }, [organisationId, fetcher]);

  return (
    <section
      className="portal-band commerce-panel commerce-allowances"
      aria-labelledby="commerce-allowances-title"
    >
      <div className="section-heading">
        <div>
          <h2 id="commerce-allowances-title">{text.title}</h2>
          <p>{text.intro}</p>
        </div>
      </div>
      {renderAllowanceBody(text, { ...props, onApplied: refreshOffer }, state)}
    </section>
  );

  async function refreshOffer(offerId: string): Promise<void> {
    try {
      const view = await readOfferPriceAllowance(
        organisationId,
        offerId,
        fetcher,
      );
      setState((current) => mergeRefreshedView(current, offerId, view));
    } catch {}
  }
}

function renderAllowanceBody(
  text: (typeof MESSAGES)["en"],
  props: Readonly<{
    organisationId: string;
    canConfigure: boolean;
    transport: OfferPriceAllowanceTransport | undefined;
    onApplied?: (offerId: string) => void;
  }>,
  state: OfferPriceAllowanceSectionState,
): React.ReactNode {
  if (state.kind === "loading")
    return <p className="commerce-empty">{text.loading}</p>;
  if (state.kind === "failed") {
    return (
      <p role="alert" className="form-error">
        {state.message}
      </p>
    );
  }
  if (state.offers.length === 0) {
    return <p className="empty-state commerce-empty">{text.noOffers}</p>;
  }
  return (
    <ul className="commerce-allowance-list">
      {state.offers.map((offer) => (
        <li key={offer.offerId}>
          <div className="commerce-allowance-product">
            <h3>{allowanceVariantLabel(offer.variantId)}</h3>
          </div>
          <OfferPriceAllowanceControl
            organisationId={props.organisationId}
            offer={offer}
            view={state.views[offer.offerId] ?? null}
            canConfigure={props.canConfigure}
            transport={props.transport}
            busy={false}
            onApplied={
              props.onApplied === undefined
                ? undefined
                : () => props.onApplied?.(offer.offerId)
            }
          />
        </li>
      ))}
    </ul>
  );
}

function allowanceVariantLabel(variantId: string): string {
  const label = (variantId.split(":").at(-1) ?? variantId)
    .replace(/^variant_/, "")
    .replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}
