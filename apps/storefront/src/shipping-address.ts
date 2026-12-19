import { japanPostalCode } from "@kiji-kinetics/checkout/postal-codes";
import {
  isCommerceInternationalShippingCountry,
  isCommercePostalCode,
  commerceAddressNeedsState,
  type CommerceBuyerCatalogV1,
  type CommerceBuyerContactV1,
  type CommerceBuyerQuotedCheckoutV1,
  type CommerceBuyerQuotedShippingCheckoutV1,
  type CommerceBuyerShippingAddressV1,
} from "@kiji-kinetics/commerce-client";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { CHECKOUT_FIELD_COPY } from "./checkout-copy.ts";
import type {
  BuyerContactDraft,
  BuyerContactPolicy,
  BuyerOrderAccess,
  ShippingAddressDraft,
  ShippingCountryCode,
} from "./storefront-types.ts";
import { hasText, shippingCountryCopy } from "./storefront-basket.tsx";

export type ShippingCountryCopy = Readonly<{
  name: string;
  heroDetail: string;
  noServices: string;
  postalLabel: string;
  postalInputMode: "numeric" | undefined;
  /** An HTML pattern; absent where postal codes have letters. */
  postalPattern: string | undefined;
  postalHint: string;
}>;

export function parseShippingCountry(
  value: string,
): ShippingCountryCode | undefined {
  return value === "JP" ||
    value === "SG" ||
    isCommerceInternationalShippingCountry(value)
    ? value
    : undefined;
}

/**
 * The delivery countries to offer: Japan and Singapore first, then every
 * country with a published service, by name, and the current choice.
 */
export function shippingCountryOptions(
  catalog: CommerceBuyerCatalogV1,
  current: ShippingCountryCode,
): readonly ShippingCountryCode[] {
  const published = new Set<ShippingCountryCode>([current]);
  if (catalog.storefront.fulfillment === "shipping")
    for (const service of catalog.storefront.shippingServices) {
      const country = parseShippingCountry(service.destinationCountry);
      if (country !== undefined) published.add(country);
    }
  const others = [...published]
    .filter((country) => country !== "JP" && country !== "SG")
    .sort((left, right) =>
      shippingCountryCopy(left).name.localeCompare(
        shippingCountryCopy(right).name,
      ),
    );
  return ["JP", "SG", ...others];
}

export function shippingAddressWithField(
  address: ShippingAddressDraft,
  field: ShippingAddressField,
  value: string,
): ShippingAddressDraft | undefined {
  switch (address.countryCode) {
    case "JP":
      switch (field) {
        case "recipientName":
          return { ...address, recipientName: value };
        case "addressLine1":
          return { ...address, addressLine1: value };
        case "locality":
          return { ...address, locality: value };
        case "administrativeArea":
          return { ...address, administrativeArea: value };
        case "postalCode":
          return { ...address, postalCode: value };
        default:
          return assertNever(field, "Unhandled storefront state");
      }
    case "SG":
      switch (field) {
        case "recipientName":
          return { ...address, recipientName: value };
        case "addressLine1":
          return { ...address, addressLine1: value };
        case "postalCode":
          return { ...address, postalCode: value };
        case "locality":
        case "administrativeArea":
          return undefined;
        default:
          return assertNever(field, "Unhandled storefront state");
      }
    default:
      switch (field) {
        case "recipientName":
          return { ...address, recipientName: value };
        case "addressLine1":
          return { ...address, addressLine1: value };
        case "locality":
          return { ...address, locality: value };
        case "administrativeArea":
          return commerceAddressNeedsState(address.countryCode)
            ? { ...address, administrativeArea: value }
            : undefined;
        case "postalCode":
          return { ...address, postalCode: value };
        default:
          return assertNever(field, "Unhandled storefront state");
      }
  }
}

function oneSpaced(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

export function normalizedShippingAddress(
  address: ShippingAddressDraft,
): CommerceBuyerShippingAddressV1 {
  switch (address.countryCode) {
    case "JP":
      return {
        countryCode: "JP",
        recipientName: oneSpaced(address.recipientName),
        addressLine1: oneSpaced(address.addressLine1),
        locality: oneSpaced(address.locality),
        administrativeArea: oneSpaced(address.administrativeArea),
        postalCode: normalizedJapanesePostalCode(address.postalCode),
      };
    case "SG":
      return {
        countryCode: "SG",
        recipientName: oneSpaced(address.recipientName),
        addressLine1: oneSpaced(address.addressLine1),
        locality: "Singapore",
        postalCode: address.postalCode.trim(),
      };
    default:
      return {
        countryCode: address.countryCode,
        recipientName: oneSpaced(address.recipientName),
        addressLine1: oneSpaced(address.addressLine1),
        locality: oneSpaced(address.locality),
        ...(address.administrativeArea === undefined
          ? {}
          : {
              administrativeArea: address.administrativeArea
                .trim()
                .toUpperCase(),
            }),
        postalCode: address.postalCode.trim().toUpperCase(),
      };
  }
}

function normalizedJapanesePostalCode(value: string): string {
  const digits = japanPostalCode(value);
  return digits === undefined
    ? value.trim()
    : `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

export function shippingAddressForCountry(
  address: CommerceBuyerShippingAddressV1,
  countryCode: ShippingCountryCode,
): ShippingAddressDraft | undefined {
  switch (countryCode) {
    case "JP":
      return address.countryCode === "JP" ? address : undefined;
    case "SG":
      return address.countryCode === "SG" ? address : undefined;
    default:
      return address.countryCode === countryCode ? address : undefined;
  }
}

/** The address as its country writes it, one part on each line. */
export function shippingAddressLines(
  address: ShippingAddressDraft,
): readonly string[] {
  switch (address.countryCode) {
    case "JP":
      return [
        `〒${address.postalCode}`,
        `${address.administrativeArea} ${address.locality}`,
        address.addressLine1,
        address.recipientName,
      ];
    case "SG":
      return [
        address.recipientName,
        address.addressLine1,
        `${address.locality} ${address.postalCode}`,
      ];
    default:
      return [
        address.recipientName,
        address.addressLine1,
        address.locality,
        [address.administrativeArea, address.postalCode]
          .filter(hasText)
          .join(" "),
      ];
  }
}

export function shippingAddressSummary(address: ShippingAddressDraft): string {
  return shippingAddressLines(address).join(", ");
}

export function normalizedBuyerContact(
  contact: BuyerContactDraft,
  policy: BuyerContactPolicy,
): CommerceBuyerContactV1 {
  const email = contact.email.trim();
  const phone = contact.phone.trim();
  switch (policy) {
    case "email_required":
    case "email_required_phone_optional":
      return policy === "email_required" || phone.length === 0
        ? { kind: "email", email }
        : { kind: "email_and_phone", email, phone };
    case "email_and_phone_required":
      return { kind: "email_and_phone", email, phone };
    default:
      return assertNever(policy, "Unhandled storefront state");
  }
}

export function contactFieldError(
  submitted: boolean,
  field: keyof BuyerContactDraft,
  value: string,
  policy: BuyerContactPolicy,
  language: Language,
): string | undefined {
  if (!submitted) return undefined;
  const copy = CHECKOUT_FIELD_COPY[language];
  const normalized = value.trim();
  if (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized))
    return copy.emailError;
  if (field === "phone") {
    if (policy === "email_and_phone_required" && normalized.length === 0)
      return copy.phoneMissing;
    if (normalized.length > 0 && !/^\+[1-9]\d{7,14}$/u.test(normalized))
      return copy.phoneError;
  }
  return undefined;
}

export type ShippingAddressField =
  | "recipientName"
  | "addressLine1"
  | "locality"
  | "administrativeArea"
  | "postalCode";

export function shippingFieldError(
  submitted: boolean,
  field: ShippingAddressField,
  address: ShippingAddressDraft,
  language: Language,
): string | undefined {
  if (!submitted) return undefined;
  const copy = CHECKOUT_FIELD_COPY[language];
  switch (field) {
    case "recipientName":
      return address.recipientName.trim().length === 0
        ? copy.recipientError
        : undefined;
    case "addressLine1":
      return address.addressLine1.trim().length === 0
        ? copy.addressError
        : undefined;
    case "locality":
      return address.countryCode !== "SG" &&
        address.locality.trim().length === 0
        ? copy.localityError
        : undefined;
    case "administrativeArea":
      return address.countryCode !== "SG" &&
        (address.countryCode === "JP" ||
          commerceAddressNeedsState(address.countryCode)) &&
        (address.administrativeArea ?? "").trim().length === 0
        ? copy.areaError
        : undefined;
    case "postalCode":
      return postalCodeIsValid(address)
        ? undefined
        : (copy.postalError ??
            shippingCountryCopy(address.countryCode).postalHint);
    default:
      return assertNever(field, "Unhandled address field");
  }
}

function postalCodeIsValid(address: ShippingAddressDraft): boolean {
  const postalCode = address.postalCode.trim();
  switch (address.countryCode) {
    case "JP":
      return japanPostalCode(postalCode) !== undefined;
    case "SG":
      return /^\d{6}$/u.test(postalCode);
    default:
      return isCommercePostalCode(address.countryCode, address.postalCode);
  }
}

export function focusFirstInvalidField(form: HTMLFormElement): void {
  // A fieldset with an invalid field is invalid too, and takes no focus.
  form
    .querySelector<HTMLElement>(":is(input, select, textarea):invalid")
    ?.focus();
}

export function quoteHasExpired(
  quote: CommerceBuyerQuotedCheckoutV1 | CommerceBuyerQuotedShippingCheckoutV1,
): boolean {
  return Date.parse(quote.quote.expiresAt) <= Date.now();
}

export function newRunId(): string {
  return `storefront_${crypto.randomUUID()}`;
}

export function createOrderAccess(
  checkoutId: string,
  token: string,
): BuyerOrderAccess {
  const fragment = new URLSearchParams({ order: checkoutId, access: token });
  const returnUrl = `${window.location.origin}${window.location.pathname}#${fragment.toString()}`;
  return { checkoutId, token, returnUrl };
}
