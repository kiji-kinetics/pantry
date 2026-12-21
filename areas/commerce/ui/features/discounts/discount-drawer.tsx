import React from "react";
import { Link } from "react-router";
import {
  DISCOUNT_TITLE_LIMIT,
  parseShopDiscountDraft,
  type ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import {
  Button,
  DateField,
  SegmentedChoice,
  SideDrawer,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { DISCOUNT_MESSAGES } from "./discount-messages";
import "../shop-form.css";

type Offer = ShopDiscountDraft["offer"]["kind"];

type Fields = Readonly<{
  title: string;
  method: "code" | "automatic";
  code: string;
  offer: Offer;
  value: string;
  minimum: string;
  usageLimit: string;
  lastDay: string;
  oncePerCustomer: boolean;
}>;

const EMPTY: Fields = {
  title: "",
  method: "code",
  code: "",
  offer: "percent",
  value: "",
  minimum: "",
  usageLimit: "",
  lastDay: "",
  oncePerCustomer: false,
};

/** A whole number, or null for an empty field. A wrong one gives NaN. */
function whole(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

/** The first instant after the chosen day, on the person's clock. */
function endOf(lastDay: string): string | null {
  if (lastDay === "") return null;
  const [year = 0, month = 1, day = 1] = lastDay.split("-").map(Number);
  return new Date(year, month - 1, day + 1).toISOString();
}

/** The discount that the fields make, or null when a field has a wrong value. */
function draftOf(fields: Fields): ShopDiscountDraft | null {
  const value = whole(fields.value);
  return parseShopDiscountDraft({
    title: fields.title,
    code: fields.method === "code" ? fields.code : null,
    offer:
      fields.offer === "free_shipping"
        ? { kind: fields.offer }
        : fields.offer === "percent"
          ? { kind: fields.offer, percent: value }
          : { kind: fields.offer, amountMinor: value },
    productIds: null,
    minimumSubtotalMinor: whole(fields.minimum),
    startsAt: null,
    endsAt: endOf(fields.lastDay),
    usageLimit: whole(fields.usageLimit),
    oncePerCustomer: fields.oncePerCustomer,
  });
}

export function DiscountDrawer(
  props: Readonly<{
    open: boolean;
    busy: boolean;
    /** Why the last save was refused, or null. */
    failure: string | null;
    /** The shops whose checkout page has no field for a code yet. */
    shopsWithoutCodeField: readonly string[];
    /** The Checkout tab, where the owner turns that field on. */
    checkoutHref: string;
    save: (draft: ShopDiscountDraft) => void;
    close: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(DISCOUNT_MESSAGES);
  const text = messages.form;
  const language = useLanguage();
  const formId = React.useId();
  const [fields, setFields] = React.useState(EMPTY);
  const [checked, setChecked] = React.useState(false);
  const { open } = props;
  React.useEffect(() => {
    if (!open) return;
    setFields(EMPTY);
    setChecked(false);
  }, [open]);
  const set = (change: Partial<Fields>) =>
    setFields((current) => ({ ...current, ...change }));
  const draft = draftOf(fields);
  const failure =
    props.failure ??
    (checked && draft === null ? messages.failure.discount_invalid : null);
  const numberField = (
    name: "value" | "minimum" | "usageLimit",
    label: string,
    limits: Readonly<{ required?: boolean; max?: number }>,
  ) => (
    <label className="shop-form-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        {...limits}
        placeholder={limits.required === true ? undefined : text.optional}
        value={fields[name]}
        onChange={(event) => set({ [name]: event.target.value })}
      />
    </label>
  );
  return (
    <SideDrawer
      open={open}
      title={messages.add}
      close={props.close}
      footer={
        <Button
          variant="primary"
          type="submit"
          form={formId}
          disabled={props.busy}
        >
          {messages.add}
        </Button>
      }
    >
      <form
        id={formId}
        className="side-drawer-body shop-form"
        onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          if (draft !== null) props.save(draft);
        }}
      >
        <label className="shop-form-field">
          <span>{text.title}</span>
          <input
            required
            maxLength={DISCOUNT_TITLE_LIMIT}
            value={fields.title}
            onChange={(event) => set({ title: event.target.value })}
          />
          <small>{text.titleHint}</small>
        </label>
        <div className="shop-form-field">
          <span aria-hidden="true">{text.method}</span>
          <SegmentedChoice
            label={text.method}
            options={[
              { value: "code", label: text.withCode },
              { value: "automatic", label: text.byItself },
            ]}
            value={fields.method}
            onChange={(method) => set({ method })}
          />
        </div>
        {fields.method === "code" ? (
          <label className="shop-form-field">
            <span>{text.code}</span>
            <input
              required
              className="discount-code"
              pattern="\s*[A-Za-z0-9_\-]{3,40}\s*"
              title={text.codeHint}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              value={fields.code}
              onChange={(event) => set({ code: event.target.value })}
            />
            <small>{text.codeHint}</small>
          </label>
        ) : null}
        {fields.method === "code" && props.shopsWithoutCodeField.length > 0 ? (
          <p className="shop-form-note discount-code-field-off" role="note">
            {text.codeFieldOff(
              new Intl.ListFormat(portalLocale()).format(
                props.shopsWithoutCodeField,
              ),
            )}{" "}
            <Link to={props.checkoutHref}>
              {text.codeFieldTurnOn(workspacePageText("menus", language).title)}
            </Link>
          </p>
        ) : null}
        <div className="shop-form-field">
          <span aria-hidden="true">{text.offer}</span>
          <SegmentedChoice
            label={text.offer}
            options={[
              { value: "percent", label: text.percent },
              { value: "amount", label: text.amount },
              { value: "free_shipping", label: text.freeShipping },
            ]}
            value={fields.offer}
            onChange={(offer) => set({ offer, value: "" })}
          />
        </div>
        {fields.offer === "free_shipping" ? (
          <p className="shop-form-note">{text.shippingNote}</p>
        ) : (
          numberField(
            "value",
            fields.offer === "percent" ? text.percentValue : text.amountValue,
            fields.offer === "percent"
              ? { required: true, max: 100 }
              : { required: true },
          )
        )}
        {numberField("minimum", text.minimum, {})}
        {numberField("usageLimit", text.usageLimit, {})}
        <div className="shop-form-field">
          <span aria-hidden="true">{text.end}</span>
          <DateField
            label={text.end}
            value={fields.lastDay}
            min={today()}
            placeholder={text.noEnd}
            onChange={(lastDay) => set({ lastDay })}
          />
        </div>
        <label className="shop-form-check">
          <input
            type="checkbox"
            checked={fields.oncePerCustomer}
            onChange={(event) => set({ oncePerCustomer: event.target.checked })}
          />
          <span>{text.once}</span>
        </label>
        <p className="shop-form-note">{text.finalNote}</p>
        {failure === null ? null : (
          <p ref={showWhole} className="error-text" role="alert">
            {failure}
          </p>
        )}
      </form>
    </SideDrawer>
  );
}

/** On a phone the refusal is below the edge of the form. */
function showWhole(node: HTMLElement | null): void {
  node?.scrollIntoView({ block: "nearest" });
}

function today(): string {
  const now = new Date();
  const two = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
