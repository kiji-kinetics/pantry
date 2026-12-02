import React from "react";
import "./example-data.css";

/** The demo sets this attribute on the root element while it runs in a tab. */
export const EXAMPLE_DATA_ATTRIBUTE = "data-example-data";
/** The address that ends the demo. */
export const EXAMPLE_DATA_EXIT = "/demo/exit";
export const EXAMPLE_DATA_TEXT = "Example data · Exit";
export const EXAMPLE_DATA_NAME = "Example data. Exit the demo.";
/** The class of the label that floats over a page with no header for it. */
export const EXAMPLE_DATA_FLOATING_CLASS = "example-data-floating";

/**
 * The label of the demo, for the header of a page that fills the window. It
 * says that the data is an example, and its link leaves the demo. While a
 * header shows it, the floating label is hidden, so it covers no control.
 * Outside the demo it renders nothing.
 */
export function ExampleDataLabel(): React.ReactNode {
  if (
    typeof document === "undefined" ||
    !document.documentElement.hasAttribute(EXAMPLE_DATA_ATTRIBUTE)
  )
    return null;
  return (
    <a
      className="example-data-label"
      href={EXAMPLE_DATA_EXIT}
      aria-label={EXAMPLE_DATA_NAME}
    >
      {EXAMPLE_DATA_TEXT}
    </a>
  );
}
