import type { CheckoutProfile } from "@kiji-kinetics/commerce-contracts";
import React from "react";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHECKOUT_MESSAGES } from "./checkout-messages";

export function ProfileState(props: {
  readonly state: CheckoutProfile["lifecycle"]["state"];
}): React.ReactNode {
  const text = useMessages(CHECKOUT_MESSAGES);
  return (
    <span
      className={`checkout-profile-state checkout-profile-state-${props.state}`}
    >
      {text.lifecycle[props.state]}
    </span>
  );
}
