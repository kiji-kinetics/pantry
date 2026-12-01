"use client";

import { createElement, useEffect, useRef, type ReactNode } from "react";

import type {
  Checkout,
  CheckoutOptions,
  CheckoutResult,
} from "../client/index.ts";

export type CheckoutHostProps = CheckoutOptions & {
  /** The object of `createCheckout`. Make it once, outside of the component. */
  readonly checkout: Checkout;
  /**
   * How the checkout ended in the browser. It is a hint: the shop's server
   * learns the order from the engine. It is not called when the component goes.
   */
  readonly onResult?: (result: CheckoutResult) => void;
  /** The payment starts to wait for the buyer, or it is open again. */
  readonly onPending?: (pending: boolean) => void;
  readonly className?: string;
};

/** The checkout inside the page. It starts again only for other options. */
export function CheckoutHost(props: CheckoutHostProps): ReactNode {
  const { checkout, onResult, onPending, className, ...options } = props;
  const element = useRef<HTMLDivElement>(null);
  const latest = useRef({ options, onResult, onPending });
  useEffect(() => {
    latest.current = { options, onResult, onPending };
  });
  // A parent that renders again makes new objects with the same values.
  const key = JSON.stringify(options);
  useEffect(() => {
    const host = element.current;
    if (host === null) return undefined;
    let current = true;
    const mounted = checkout.mount(host, latest.current.options);
    const stop = mounted.onPending((pending) =>
      latest.current.onPending?.(pending),
    );
    void mounted.result.then((result) => {
      if (current) latest.current.onResult?.(result);
    });
    return () => {
      current = false;
      stop();
      mounted.unmount();
    };
  }, [checkout, key]);
  return createElement("div", { ref: element, className });
}
