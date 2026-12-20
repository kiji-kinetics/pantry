import React from "react";
import type { CommerceBuyerModifierGroupV1 } from "@kiji-kinetics/commerce-client";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import type {
  CafeFlavorMenuCopy,
  CafeFlavorMenuGroup,
  CafeProductConfiguration,
  Feedback,
} from "./storefront-types.ts";
import {
  QuantityStepper,
  cafeModifierName,
  hasText,
  money,
} from "./storefront-basket.tsx";

export class MobileCheckoutBar extends React.Component<
  Readonly<{
    count: number;
    label: string;
    total: string;
    /** Opens the cart drawer instead of scrolling to the basket. */
    onOpen?: () => void;
  }>,
  Readonly<{ basketVisible: boolean }>
> {
  state = { basketVisible: false };
  #observer: IntersectionObserver | undefined;

  componentDidMount(): void {
    const basket = document.querySelector(".cafe-basket");
    if (basket === null || typeof IntersectionObserver === "undefined") return;
    this.#observer = new IntersectionObserver(this.handleIntersection, {
      threshold: 0.25,
    });
    this.#observer.observe(basket);
  }

  componentWillUnmount(): void {
    this.#observer?.disconnect();
  }

  handleIntersection = (
    entries: readonly IntersectionObserverEntry[],
  ): void => {
    const entry = entries[0];
    if (entry !== undefined)
      this.setState({ basketVisible: entry.isIntersecting });
  };

  render(): React.ReactNode {
    const className = this.state.basketVisible
      ? "mobile-checkout-bar mobile-checkout-bar-hidden"
      : "mobile-checkout-bar";
    const contents = (
      <>
        <span className="mobile-checkout-count" aria-hidden="true">
          {this.props.count}
        </span>
        <strong>{this.props.label}</strong>
        <span className="mobile-checkout-total">{this.props.total}</span>
      </>
    );
    return this.props.onOpen === undefined ? (
      <a className={className} href="#pickup-summary-heading">
        {contents}
      </a>
    ) : (
      <button
        className="mobile-checkout-bar"
        type="button"
        onClick={this.props.onOpen}
      >
        {contents}
      </button>
    );
  }
}

export function CafeFlavorMenu(
  props: Readonly<{ copy: CafeFlavorMenuCopy; showcase: boolean }>,
): React.ReactNode {
  // The menu art carries the Nuki Café name, so only the showcase shows it.
  return (
    <section
      className={
        props.showcase
          ? "cafe-flavor-menu"
          : "cafe-flavor-menu cafe-flavor-menu-plain"
      }
      aria-labelledby="cafe-flavor-menu-heading"
    >
      {props.showcase ? (
        <figure className="cafe-flavor-menu-art">
          <img
            src="/products/nuki-french-taiwanese-menu.webp"
            alt={props.copy.imageAlt}
            width={1024}
            height={1536}
          />
        </figure>
      ) : null}
      <div className="cafe-flavor-menu-copy">
        <p className="eyebrow">{props.copy.eyebrow}</p>
        <h2 id="cafe-flavor-menu-heading">{props.copy.heading}</h2>
        <p>{props.copy.detail}</p>
        <div className="cafe-flavor-grid">
          {props.copy.groups.map(renderCafeFlavorGroup)}
        </div>
        <p className="cafe-packaging-note">{props.copy.packagingDetail}</p>
      </div>
    </section>
  );
}

function renderCafeFlavorGroup(group: CafeFlavorMenuGroup): React.ReactNode {
  return (
    <section
      className={`cafe-flavor-group cafe-flavor-${group.id}`}
      key={group.id}
    >
      <h3>
        <span aria-hidden="true" />
        {group.name}
      </h3>
      <ul>
        <li>
          <a href={`#${group.productIds[0]}`}>{group.items[0]}</a>
        </li>
        <li>
          <a href={`#${group.productIds[1]}`}>{group.items[1]}</a>
        </li>
        <li>
          <a href={`#${group.productIds[2]}`}>{group.items[2]}</a>
        </li>
      </ul>
    </section>
  );
}

export function CafeMenuItem(
  props: Readonly<{
    id: string;
    itemKey: string;
    flavor: CafeProductConfiguration["flavor"];
    imageUrl: string | undefined;
    imageAlt: string;
    category: string;
    title: string;
    description: string;
    allergenLine?: string;
    preparationLabel: string;
    timingLabel: string;
    price: Readonly<{ amountMinor: number; currency: string }>;
    availability: "available" | "unavailable";
    soldOutLabel: string;
    addVisibleLabel: string;
    addLabel: string;
    removeLabel: string;
    selectedLabel: string;
    quantity: number;
    onDecrease: React.MouseEventHandler<HTMLButtonElement>;
    onIncrease: React.MouseEventHandler<HTMLButtonElement>;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <article
      className={`cafe-menu-item cafe-menu-item-${props.availability} cafe-menu-item-${props.flavor}`}
      id={props.id}
    >
      <div className="cafe-menu-item-media">
        {props.imageUrl === undefined ? (
          <div className="cafe-menu-item-mark" aria-hidden="true">
            {props.title.slice(0, 1)}
          </div>
        ) : (
          <img
            src={props.imageUrl}
            alt={props.imageAlt}
            width={1448}
            height={1086}
            loading="lazy"
          />
        )}
        {props.availability === "unavailable" ? (
          <span>{props.soldOutLabel}</span>
        ) : null}
      </div>
      <div className="cafe-menu-item-copy">
        <div>
          <p className="eyebrow">{props.category}</p>
          <h4>{props.title}</h4>
          <p>{props.description}</p>
          {props.preparationLabel.length === 0 ? null : (
            <div className="menu-item-details">
              <span>{props.preparationLabel}</span>
              <span>{props.timingLabel}</span>
            </div>
          )}
          {props.allergenLine === undefined ? null : (
            <p className="menu-item-allergens">{props.allergenLine}</p>
          )}
        </div>
        {props.children}
        <strong className="menu-item-price">{money(props.price)}</strong>
        <QuantityStepper
          itemKey={props.itemKey}
          label={props.title}
          addVisibleLabel={props.addVisibleLabel}
          addLabel={props.addLabel}
          removeLabel={props.removeLabel}
          selectedLabel={props.selectedLabel}
          value={props.quantity}
          minimum={0}
          maximum={props.availability === "available" ? 12 : 0}
          onDecrease={props.onDecrease}
          onIncrease={props.onIncrease}
        />
      </div>
    </article>
  );
}

export function CafeModifierControls(
  props: Readonly<{
    menuEntryId: string;
    groups: readonly CommerceBuyerModifierGroupV1[];
    selectedOptionIds: readonly string[];
    disabled: boolean;
    language: Language;
    /** The demo presentation names its oat milk with its own text. */
    demo: boolean;
    label: string;
    onChange: React.ChangeEventHandler<HTMLInputElement>;
  }>,
): React.ReactNode {
  if (props.groups.length === 0) return null;
  const controls: React.ReactNode[] = [];
  for (const group of props.groups) {
    for (const option of group.options) {
      controls.push(
        <label className="modifier-control" key={option.modifierOptionId}>
          <input
            type="checkbox"
            data-menu-entry-id={props.menuEntryId}
            value={option.modifierOptionId}
            checked={props.selectedOptionIds.includes(option.modifierOptionId)}
            disabled={props.disabled}
            onChange={props.onChange}
          />
          <span>
            <strong>
              {cafeModifierName(
                props.language,
                option.modifierOptionId,
                option.name,
                props.demo,
              )}
            </strong>
            <small>+{money(option.priceDelta)}</small>
          </span>
        </label>,
      );
    }
  }
  return (
    <fieldset className="modifier-group">
      <legend>{props.label}</legend>
      {controls}
    </fieldset>
  );
}

export function FormField(
  props: Readonly<{
    id: string;
    label: string;
    type?: "text" | "email" | "tel";
    autoComplete: string;
    placeholder?: string;
    value: string;
    onChange: React.ChangeEventHandler<HTMLInputElement>;
    inputMode?: "numeric";
    pattern?: string;
    hint?: string;
    error?: string;
    required?: boolean;
  }>,
): React.ReactNode {
  const hintId = props.hint === undefined ? undefined : `${props.id}-hint`;
  const errorId = props.error === undefined ? undefined : `${props.id}-error`;
  const describedBy = [hintId, errorId].filter(hasText).join(" ");
  return (
    <label className="field" htmlFor={props.id}>
      <span>{props.label}</span>
      <input
        id={props.id}
        name={props.id}
        type={props.type ?? "text"}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        pattern={props.pattern}
        placeholder={props.placeholder}
        spellCheck={props.type === "email" ? false : undefined}
        aria-describedby={describedBy.length === 0 ? undefined : describedBy}
        aria-invalid={props.error === undefined ? undefined : "true"}
        value={props.value}
        onChange={props.onChange}
        required={props.required ?? true}
      />
      {props.hint === undefined ? null : (
        <small id={hintId}>{props.hint}</small>
      )}
      {props.error === undefined ? null : (
        <small className="field-error" id={errorId} role="alert">
          {props.error}
        </small>
      )}
    </label>
  );
}

export type QuantityStepperProps = Readonly<{
  itemKey: string;
  label: string;
  addVisibleLabel: string;
  addLabel: string;
  removeLabel: string;
  selectedLabel: string;
  value: number;
  minimum: 0 | 1;
  maximum: 0 | 12;
  onDecrease: React.MouseEventHandler<HTMLButtonElement>;
  onIncrease: React.MouseEventHandler<HTMLButtonElement>;
}>;

export class QuoteCountdown extends React.Component<
  Readonly<{ expiresAt: string; label: string }>,
  Readonly<{ now: number }>
> {
  state = { now: Date.now() };
  #timer: number | undefined;

  componentDidMount(): void {
    this.#timer = window.setInterval(this.tick, 1_000);
  }

  componentWillUnmount(): void {
    if (this.#timer !== undefined) window.clearInterval(this.#timer);
  }

  tick = (): void => {
    this.setState({ now: Date.now() });
  };

  render(): React.ReactNode {
    const remaining = Math.max(
      0,
      Date.parse(this.props.expiresAt) - this.state.now,
    );
    if (remaining === 0) return null;
    const totalSeconds = Math.round(remaining / 1_000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return (
      <p className="quote-countdown" aria-hidden="true">
        <span className="quote-countdown-dot" />
        {this.props.label} · {minutes}:{seconds}
      </p>
    );
  }
}

export function StatusView(
  props: Readonly<{
    title: string;
    detail: string;
    actionLabel?: string;
    onAction?: () => void;
  }>,
): React.ReactNode {
  return (
    <div className="checkout-shell">
      <section className="status-card">
        <h1 tabIndex={-1}>{props.title}</h1>
        <p>{props.detail}</p>
        {props.actionLabel === undefined ||
        props.onAction === undefined ? null : (
          <button
            className="primary-button"
            type="button"
            onClick={props.onAction}
          >
            {props.actionLabel}
          </button>
        )}
      </section>
    </div>
  );
}

export function EmptyCatalog(
  props: Readonly<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  }>,
): React.ReactNode {
  return (
    <section className="empty-card">
      <h2>Today’s selection is unavailable</h2>
      <p>{props.message} Try again when the café has replenished stock.</p>
      {props.actionLabel === undefined ||
      props.onAction === undefined ? null : (
        <button
          className="secondary-button"
          type="button"
          onClick={props.onAction}
        >
          {props.actionLabel}
        </button>
      )}
    </section>
  );
}

export function FeedbackView(
  props: Readonly<{ feedback: Feedback }>,
): React.ReactNode {
  switch (props.feedback.kind) {
    case "none":
      return null;
    case "error":
      return (
        <p className="error-message" role="alert" tabIndex={-1}>
          {props.feedback.message}
        </p>
      );
    case "notice":
      return (
        <p className="notice-message" role="status">
          {props.feedback.message}
        </p>
      );
    default:
      return assertNever(props.feedback, "Unhandled storefront state");
  }
}
