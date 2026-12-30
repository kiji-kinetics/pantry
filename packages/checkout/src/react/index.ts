"use client";

import { createElement, useEffect, useRef, type ReactNode } from "react";

import type {
  Checkout,
  CheckoutOptions,
  CheckoutResult,
} from "../client/index.ts";

type CheckoutHostProps = CheckoutOptions & {
  readonly checkout: Checkout;
  readonly onResult?: (result: CheckoutResult) => void;
  readonly onPending?: (pending: boolean) => void;
  readonly className?: string;
};

export function CheckoutHost(props: CheckoutHostProps): ReactNode {
  const { checkout, onResult, onPending, className, ...options } = props;
  const element = useRef<HTMLDivElement>(null);
  const latest = useRef({ options, onResult, onPending });
  useEffect(() => {
    latest.current = { options, onResult, onPending };
  });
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
