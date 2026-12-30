import type React from "react";

export function AccountFailure(
  props: Readonly<{ failure: string | null }>,
): React.ReactNode {
  return props.failure === null ? null : (
    <p className="error-text" role="alert">
      {props.failure}
    </p>
  );
}
