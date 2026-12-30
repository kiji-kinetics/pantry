import {
  parseSetCommerceShopLocationV1,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import { controlRefusal } from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";

import type { ShopLocationSetting } from "./requests";

/** The form as the person types it, with the revision that it opened with. */
export type LocationDraft = Readonly<{
  revision: number;
  address: string;
  latitude: string;
  longitude: string;
}>;

/** The field of the form that is wrong, and why. */
export type LocationProblem = Readonly<{
  field: "address" | "latitude" | "longitude";
  reason: string;
}>;

export function draftOf({
  revision,
  location,
}: ShopLocationSetting): LocationDraft {
  const position = location?.position ?? null;
  return {
    revision,
    address: location?.address ?? "",
    latitude: position === null ? "" : String(position.latitude),
    longitude: position === null ? "" : String(position.longitude),
  };
}

/** A number as a Japanese input method or another page can write it. */
function plain(text: string): string {
  return text.normalize("NFKC").replaceAll("−", "-").trim();
}

/** The two numbers of "35.710063, 139.8107", as Google Maps copies a point. */
export function splitPosition(
  text: string,
): Pick<LocationDraft, "latitude" | "longitude"> | null {
  const pair =
    /^\(?\s*([+-]?[\d.]+)(?:\s*[,、]\s*|\s+)([+-]?[\d.]+)\s*\)?$/u.exec(
      plain(text),
    );
  return pair?.[1] === undefined || pair[2] === undefined
    ? null
    : { latitude: pair[1], longitude: pair[2] };
}

/** Not a number: Commerce's rule then names the field. */
function coordinate(text: string): number {
  const written = plain(text);
  return /^[+-]?\d+(?:\.\d+)?$/u.test(written) ? Number(written) : Number.NaN;
}

/** The change that the form asks for, or its first wrong field. */
export function locationOf(
  draft: LocationDraft,
):
  | Readonly<{ ok: true; location: ShopLocation }>
  | Readonly<{ ok: false; problem: LocationProblem }> {
  const { address } = draft;
  const { latitude, longitude } = {
    ...draft,
    ...(draft.longitude.trim() === "" ? splitPosition(draft.latitude) : null),
  };
  const noLatitude = latitude.trim() === "";
  const noLongitude = longitude.trim() === "";
  const read = parseSetCommerceShopLocationV1({
    expectedRevision: draft.revision,
    location: {
      address,
      position:
        noLatitude || noLongitude
          ? null
          : {
              latitude: coordinate(latitude),
              longitude: coordinate(longitude),
            },
    },
  });
  if (!read.ok)
    return {
      ok: false,
      problem: {
        field: formField(read.error.field),
        reason: read.error.reason,
      },
    };
  // One coordinate alone is half a position, not a location without one.
  if (noLatitude !== noLongitude)
    return {
      ok: false,
      problem: {
        field: noLatitude ? "latitude" : "longitude",
        reason: "missing",
      },
    };
  return read.value.location === null
    ? { ok: false, problem: { field: "address", reason: "empty" } }
    : { ok: true, location: read.value.location };
}

/**
 * The field that the operation `shop_location.set` refused, or null for
 * another failure.
 */
export function refusedField(error: unknown): LocationProblem | null {
  const body = controlRefusal(error)?.body;
  const detail = isRecord(body) ? body.detail : null;
  return isRecord(body) &&
    body.error === "shop_location_invalid" &&
    isRecord(detail) &&
    typeof detail.field === "string"
    ? { field: formField(detail.field), reason: "invalid" }
    : null;
}

function formField(field: string): LocationProblem["field"] {
  switch (field) {
    case "position":
    case "position.latitude":
      return "latitude";
    case "position.longitude":
      return "longitude";
    default:
      return "address";
  }
}

/** Google Maps at the position, or at the address when there is no position. */
export function googleMapsUrl({ address, position }: ShopLocation): string {
  const query =
    position === null
      ? address.split("\n").join(" ")
      : `${String(position.latitude)},${String(position.longitude)}`;
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query }).toString()}`;
}
