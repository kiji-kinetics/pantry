import React from "react";
import type {
  CommerceBuyerShopPlaceV1,
  ShopLocation,
} from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";
import { SHOP_PLACE_COPY } from "./checkout-copy.ts";

export function ShopPlace(
  props: Readonly<{
    place: CommerceBuyerShopPlaceV1;
    language: Language;
  }>,
): React.ReactNode {
  const { shopLocation: location, shopMapKey: key } = props.place;
  if (location === undefined) return null;
  const copy = SHOP_PLACE_COPY[props.language];
  return (
    <section className="order-panel" aria-labelledby="shop-place-heading">
      <h2 id="shop-place-heading">{copy.heading}</h2>
      <address className="shop-place-address">{location.address}</address>
      {key === undefined ? null : (
        <iframe
          className="shop-place-map"
          title={copy.map}
          src={mapFrameUrl(location, key, props.language)}
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          allowFullScreen
        />
      )}
      <a
        className="secondary-button shop-place-link"
        href={mapPageUrl(location)}
        rel="noreferrer"
        target="_blank"
      >
        {copy.open}
      </a>
    </section>
  );
}

function mapFrameUrl(
  location: ShopLocation,
  key: string,
  language: Language,
): string {
  const { position } = location;
  const query = new URLSearchParams({
    key,
    q: position === null ? addressLine(location) : plusCode(position),
    zoom: "16",
    language,
  });
  return `https://www.google.com/maps/embed/v1/place?${query.toString()}`;
}

function mapPageUrl(location: ShopLocation): string {
  const { position } = location;
  const query = new URLSearchParams({
    api: "1",
    query:
      position === null
        ? addressLine(location)
        : `${String(position.latitude)},${String(position.longitude)}`,
  });
  return `https://www.google.com/maps/search/?${query.toString()}`;
}

function addressLine(location: ShopLocation): string {
  return location.address.replaceAll("\n", " ");
}

const PLUS_CODE_DIGITS = "23456789CFGHJMPQRVWX";

function plusCode(position: NonNullable<ShopLocation["position"]>): string {
  const north = Math.min(
    Math.floor((Math.round(position.latitude * 1e6) + 90e6) / 25),
    180 * 40_000 - 1,
  );
  const east =
    Math.floor(((Math.round(position.longitude * 1e6) + 180e6) * 32) / 1_000) %
    (360 * 32_000);
  let code = PLUS_CODE_DIGITS.charAt((north % 5) * 4 + (east % 4));
  let row = Math.floor(north / 5);
  let column = Math.floor(east / 4);
  for (let pair = 0; pair < 5; pair += 1) {
    if (pair === 1) code = `+${code}`;
    code =
      PLUS_CODE_DIGITS.charAt(row % 20) +
      PLUS_CODE_DIGITS.charAt(column % 20) +
      code;
    row = Math.floor(row / 20);
    column = Math.floor(column / 20);
  }
  return code;
}
