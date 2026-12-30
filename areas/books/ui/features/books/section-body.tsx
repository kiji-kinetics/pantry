import React from "react";

export function SectionBody(
  props: Readonly<{
    notice: string | null;
    failure: string | null;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <>
      {props.notice === null ? null : (
        <p className="books-muted" role="status">
          {props.notice}
        </p>
      )}
      {props.failure === null ? (
        props.children
      ) : (
        <p className="error-text" role="alert">
          {props.failure}
        </p>
      )}
    </>
  );
}
