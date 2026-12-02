import React from "react";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useMessages } from "./language";
import "./example-data.css";

/** The demo sets this attribute on the root element while it runs in a tab. */
export const EXAMPLE_DATA_ATTRIBUTE = "data-example-data";
/** The address that ends the demo. */
export const EXAMPLE_DATA_EXIT = "/demo/exit";
/** The class of the label that floats over a page with no header for it. */
export const EXAMPLE_DATA_FLOATING_CLASS = "example-data-floating";

/** The text of the label and its accessible name, in each language. */
const MESSAGES = defineMessages({
  en: { text: "Example data · Exit", name: "Example data. Exit the demo." },
  ja: {
    text: "サンプルデータ · 終了",
    name: "サンプルデータです。デモを終了します。",
  },
});

/** The label's words for code outside React, such as the floating label. */
export function exampleDataWords(
  language: Language,
): Readonly<{ text: string; name: string }> {
  return MESSAGES[language];
}

/**
 * The label of the demo, for the header of a page that fills the window. It
 * says that the data is an example, and its link leaves the demo. While a
 * header shows it, the floating label is hidden, so it covers no control.
 * Outside the demo it renders nothing.
 */
export function ExampleDataLabel(): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (
    typeof document === "undefined" ||
    !document.documentElement.hasAttribute(EXAMPLE_DATA_ATTRIBUTE)
  )
    return null;
  return (
    <a
      className="example-data-label"
      href={EXAMPLE_DATA_EXIT}
      aria-label={messages.name}
    >
      {messages.text}
    </a>
  );
}
