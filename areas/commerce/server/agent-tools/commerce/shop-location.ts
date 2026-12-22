import {
  SHOP_ADDRESS_MAX_CHARACTERS,
  SHOP_ADDRESS_MAX_LINES,
  parseSetCommerceShopLocationV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";

import type { ShopLocationPatch } from "../../shop-location";
import { defineCommerceTool } from "./services";

/**
 * The location of the shop (Plan 170 phase 4). The agent reads it, and sets or
 * removes it as an admin does on the Hours & roster page.
 */
export const shopLocationRead = defineCommerceTool({
  name: "shop_location_read",
  description:
    "Read where the shop is, as buyers see it on the order page of a pickup order. location is null when the shop gives none. " +
    "address: the text that buyers read, with its line breaks. position: the latitude and longitude of the pin, or null when Google Maps finds the address.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "shop location read is unavailable",
  handler: ({ readShopLocation }) =>
    readShopLocation === undefined ? undefined : () => readShopLocation(),
});

const nullable = <T>(schema: object) => Type.Unsafe<T | null>(schema);
const degrees = (limit: number) =>
  nullable<number>({
    type: ["number", "null"],
    minimum: -limit,
    maximum: limit,
  });

export const shopLocationSet = defineCommerceTool({
  name: "shop_location_set",
  description:
    "Set or remove the location of the shop, as an admin does on the Hours & roster page. The order page of a pickup order shows it to buyers at once, with a Google map. " +
    `change set: writes each field that is not null and keeps the others. address: the text that buyers read, 1 to ${String(SHOP_ADDRESS_MAX_CHARACTERS)} characters on at most ${String(SHOP_ADDRESS_MAX_LINES)} lines. latitude and longitude: the pin, always both, and only when the map puts the pin of the address in the wrong place. ` +
    "change clear_position: removes the pin, so that the map finds the address again; use it with a new address when the shop moved. change remove: removes the whole location; set the other fields to null. " +
    "Use only an address and a position that the person gave. Do not guess a coordinate.",
  input: Type.Object(
    {
      change: Type.Unsafe<"set" | "clear_position" | "remove">({
        type: "string",
        enum: ["set", "clear_position", "remove"],
      }),
      address: nullable<string>(
        textLimit({
          type: ["string", "null"],
          maxLength: SHOP_ADDRESS_MAX_CHARACTERS,
        }),
      ),
      latitude: degrees(90),
      longitude: degrees(180),
    },
    { additionalProperties: false },
  ),
  decode: (input): ShopLocationPatch => {
    const { change, address, latitude, longitude } = input;
    if ((latitude === null) !== (longitude === null))
      throw new ProposalArgumentError(
        "shop_location_set needs latitude and longitude together.",
      );
    const position =
      latitude === null || longitude === null ? null : { latitude, longitude };
    if (change === "remove") {
      if (address !== null || position !== null)
        throw new ProposalArgumentError(
          "shop_location_set with change remove takes no address and no position.",
        );
      return { kind: "remove" };
    }
    if (change === "clear_position" && position !== null)
      throw new ProposalArgumentError(
        "shop_location_set with change clear_position takes no latitude and no longitude.",
      );
    if (change === "set" && address === null && position === null)
      throw new ProposalArgumentError(
        "shop_location_set needs an address or a position.",
      );
    const written = parseSetCommerceShopLocationV1({
      expectedRevision: 0,
      location: { address: address ?? "-", position },
    });
    if (!written.ok)
      throw new ProposalArgumentError(
        `shop_location_set has a wrong ${written.error.field}. The address has 1 to ${String(SHOP_ADDRESS_MAX_CHARACTERS)} characters on at most ${String(SHOP_ADDRESS_MAX_LINES)} lines.`,
      );
    return {
      kind: "set",
      ...(address === null ? {} : { address }),
      ...(change === "set" && position === null ? {} : { position }),
    };
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The same receipt answers a repeated change, and a location that stands has the same result.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceShopLocationManage,
  },
  unavailable: "shop location change is unavailable",
  prepare: ({ changeShopLocation }) =>
    changeShopLocation === undefined
      ? undefined
      : (patch, call) => changeShopLocation(patch, call.operationId),
});
