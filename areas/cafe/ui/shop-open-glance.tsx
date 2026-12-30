import React from "react";
import type { ShopHours } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { OpenStatus } from "./features/shop-hours/open-status";
import { readShopHours } from "./features/shop-hours/requests";

const MESSAGES = defineMessages({
  en: { hoursNotSet: "Hours not set" },
  ja: { hoursNotSet: "営業時間が未設定" },
});

export function ShopOpenGlance(
  props: Readonly<{ organisationId: string; now: number }>,
): React.ReactNode {
  const { organisationId } = props;
  const { read } = useLatestRead(
    React.useCallback(
      async (signal: AbortSignal) =>
        (await readShopHours(organisationId, signal)).hours,
      [organisationId],
    ),
  );
  return read.kind === "ready" ? (
    <ShopOpenFact hours={read.value} now={props.now} />
  ) : null;
}

export function ShopOpenFact(
  props: Readonly<{ hours: ShopHours | null; now: number }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return props.hours === null ? (
    <span>{messages.hoursNotSet}</span>
  ) : (
    <OpenStatus hours={props.hours} now={props.now} />
  );
}
