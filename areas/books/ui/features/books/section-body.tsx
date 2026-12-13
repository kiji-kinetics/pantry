import React from "react";

/*
 * The body of a section under a sheet of the Books workbook, such as the
 * fixed entries or the bills to pay: the notice of the last change, then the
 * grids of the section, or the failure of its read in their place.
 */
export function SectionBody(
  props: Readonly<{
    notice: string | null;
    /** The words of a failed read, or null when the read did not fail. */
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
