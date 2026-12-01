// Stripe.js and KOMOJU Fields as the frame sees them. Each one records what
// the frame gave it and passes what the buyer did to the journey's provider,
// which answers. It decides nothing.

/** Stripe's test cards: the number decides what the bank answers. */
export const CARD = {
  good: "4242424242424242",
  declined: "4000000000000002",
  challenge: "4000000000003220",
  /** The bank charges it, and the browser loses the answer. */
  lost: "4000000000000119",
} as const;

export const FAKE_STRIPE = `
window.fakeStripe = { clients: [], elements: [], created: [], confirms: 0 };
window.Stripe = (key, options) => {
  window.fakeStripe.clients.push({ key, options });
  const ask = async (path, body) => {
    const response = await fetch("https://api.stripe.com/fake/" + path, { method: "POST", body: JSON.stringify(body) });
    return response.json();
  };
  return {
    elements(elementsOptions) {
      window.fakeStripe.elements.push(elementsOptions);
      const elements = { clientSecret: elementsOptions.clientSecret, card: () => null, host: null };
      elements.create = (type, createOptions) => {
        window.fakeStripe.created.push({ type, createOptions });
        const handlers = {};
        let node = null;
        const on = (event, handler) => { handlers[event] = handler; };
        if (type === "expressCheckout") return {
          on,
          mount(container) {
            const wallet = createOptions.paymentMethods.applePay === "always" ? "Apple Pay" : "Google Pay";
            const available = window.name !== "no-wallet" && !window.fakeNoWallet;
            setTimeout(() => handlers.ready?.({ availablePaymentMethods: available ? { applePay: true } : undefined }));
            if (!available) return;
            node = document.createElement("button");
            node.type = "button";
            node.textContent = wallet;
            elements.card = () => "wallet";
            node.onclick = () => handlers.confirm?.({ paymentFailed(payload) { window.fakeStripe.walletFailed = payload; } });
            container.append(node);
          },
          destroy() { node?.remove(); },
        };
        return {
          on,
          mount(container) {
            node = document.createElement("input");
            node.setAttribute("aria-label", "Card number");
            node.inputMode = "numeric";
            node.autocomplete = "off";
            node.addEventListener("input", () => handlers.change?.({ complete: node.value.length >= 16 }));
            elements.card = () => node.value;
            elements.host = container;
            container.append(node);
          },
          destroy() { node?.remove(); },
        };
      };
      return elements;
    },
    async confirmPayment({ elements, clientSecret, confirmParams }) {
      window.fakeStripe.confirms += 1;
      window.fakeStripe.confirm = confirmParams;
      const answer = await ask("confirm", { clientSecret, card: elements.card() });
      if (!answer.challenge) return answer;
      // The bank's check opens over the page.
      return new Promise((resolve) => {
        const check = document.createElement("div");
        check.setAttribute("role", "dialog");
        check.setAttribute("aria-label", "Bank check");
        for (const [label, outcome] of [["Complete", "pass"], ["Fail", "fail"]]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = label;
          button.onclick = async () => { check.remove(); resolve(await ask("authenticate", { clientSecret, outcome })); };
          check.append(button);
        }
        document.body.append(check);
      });
    },
  };
};
`;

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
        tokenize: async () => {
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
