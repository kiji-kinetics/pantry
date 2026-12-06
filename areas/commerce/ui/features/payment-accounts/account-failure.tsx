import type React from "react";

/** Why a read or a change of a payment account failed; nothing without one. */
export function AccountFailure(
  props: Readonly<{ failure: string | null }>,
): React.ReactNode {
  return props.failure === null ? null : (
    <p className="error-text" role="alert">
      {props.failure}
    </p>
  );
}
