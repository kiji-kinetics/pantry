import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The names of the sources of a reply draft that the server words: the kind
 * of a Memory, and the name of an order or a purchase request. The server
 * sends the English name (`INBOX_TEXTS.text`), and the Inbox shows the name
 * of its person's language (`INBOX_TEXTS.in`). An order's name and a request
 * id are data and stay as they are.
 */
export const INBOX_TEXTS = defineServerTexts({
  // The kind of a Memory, with the Japanese of the Portal's Memory page.
  Fact: "事実",
  Preference: "好み",
  Lesson: "教訓",

  // A commerce record.
  "Order {name}": "注文 {name}",
  "Purchase request {id}": "発注依頼 {id}",
});
