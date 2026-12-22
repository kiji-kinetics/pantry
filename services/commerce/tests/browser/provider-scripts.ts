// KOMOJU Fields and Square's card as the frame and the storefront see them.
// Each one records what it was given and passes what the buyer did to the
// journey's provider, which answers. It decides nothing.

/** Test cards: the number decides what the bank answers. */
export const CARD = {
  good: "4242424242424242",
  declined: "4000000000000002",
  challenge: "4000000000003220",
  /** The bank charges it, and the browser loses the answer. */
  lost: "4000000000000119",
} as const;

export const FAKE_KOMOJU = `
window.fakeKomoju = { attributes: [], reporting: window.komojuErrorReporting, submits: 0 };
class FakeKomojuFields extends HTMLElement {
  connectedCallback() {
    window.fakeKomoju.attributes.push(Object.fromEntries([...this.attributes].map((item) => [item.name, item.value])));
    const theme = document.createElement("link");
    theme.rel = "stylesheet";
    theme.href = this.getAttribute("theme");
    this.input = document.createElement("input");
    this.input.setAttribute("aria-label", "Card number");
    this.append(theme, this.input);
    // As the real fields: they take over the submit of a form that holds them.
    const form = this.closest("form");
    form?.parentElement?.addEventListener("submit", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      void this.submit();
    }, true);
  }
  async submit() {
    window.fakeKomoju.submits += 1;
    const event = (name, detail) => this.dispatchEvent(new CustomEvent(name, { bubbles: true, cancelable: true, detail }));
    if (this.input.value.length < 16) { event("komoju-invalid", { errors: ["number"] }); return; }
    const response = await fetch("https://komoju.com/fake/pay", { method: "POST", body: JSON.stringify({ session: this.getAttribute("session-id"), card: this.input.value }) });
    const answer = await response.json();
    if (answer.error) { event("komoju-error", { error: answer.error }); return; }
    window.location.href = answer.redirect;
    await new Promise(() => {});
  }
}
customElements.define("komoju-fields", FakeKomojuFields);
`;

export const FAKE_SQUARE = `
window.Square = {
  payments: () => ({
    card: async () => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", "Card number");
      return {
        attach: async (selector) => { document.querySelector(selector).append(input); },
        destroy: async () => { input.remove(); },
        tokenize: async (details) => {
          // What Square's sandbox form does (22 December 2026): it refuses a
          // call that lacks a field, and it fails on yen with decimals.
          const missing = ["amount", "currencyCode", "intent", "billingContact", "customerInitiated", "sellerKeyedIn"].find((field) => details?.[field] === undefined);
          if (missing !== undefined) return { status: "Invalid", errors: [{ message: "verificationDetails." + missing + " is required" }] };
          if (details.currencyCode === "JPY" && !/^\\d+$/.test(details.amount)) throw new Error("An unexpected error occurred while using Card.");
          if (input.value === "${CARD.challenge}") await new Promise((resolve) => { window.squareBank = resolve; });
          return input.value.length < 16
            ? { status: "INVALID", errors: [{ message: "The card number is not complete." }] }
            : { status: "OK", token: "cnon:card-nonce-" + (input.value === "${CARD.declined}" ? "declined" : "ok") };
        },
      };
    },
  }),
};
`;
