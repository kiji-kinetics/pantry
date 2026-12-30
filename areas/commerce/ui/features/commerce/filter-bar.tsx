import React from "react";
import "./filter-bar.css";

export function FilterCount(
  props: Readonly<{ value: number | undefined }>,
): React.ReactNode {
  return props.value === undefined ? null : (
    <>
      {" "}
      <span className="commerce-filter-count">{props.value}</span>
    </>
  );
}
