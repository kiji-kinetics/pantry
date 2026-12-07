# @kiji-kinetics/checkout

Kiji Checkout on the pages of Kiji: the storefront (shop.kiji.sh), the QR order
page (menu.kiji.sh) and the payment frame (checkout.kiji.sh). Card numbers stay
in the fields of the payment provider, inside the frame: no script of a provider
runs on the page.

Only the pages of Kiji may embed the frame. The engine refuses every other site
(Refactor 19 step 8).

## The page

The page makes a buyer session, a cart and a quoted checkout with the buyer
routes of the engine. Then it gives the checkout to the frame.

```ts
import { createCheckout } from "@kiji-kinetics/checkout/client";

const checkout = createCheckout({ merchantId, storefrontId });

const result = await checkout.open({
  checkoutId,
  token,
  locale: "ja",
  theme: { accent: "#b4532a", radius: 8 },
});
if (result.kind === "paid") showOrder(result.order);
```

- `open` shows a dialog.
- `mount(element, options)` puts the checkout into the page.
- `headless(options)` gives the methods, and the page draws the list. It starts
  when the page puts the frame in with `mountCardFrame(element)`. An `order`
  event says that the order changed: draw it again before the buyer pays.

A result in the browser is for the page only. Pantry reads the order from the
engine.

- `paid`: the order is placed.
- `pending`: the provider or the buyer still has the payment. It can become an order.
- `cancelled`: the buyer closed the checkout, and no payment waits.
- `failed`: this checkout cannot be paid any more. Quote a new one, but not after
  `payment_received`: the shop has the money, and its staff look at it.

The frame takes cards of Stripe and KOMOJU, Apple Pay and Google Pay of Stripe, and
the other methods of KOMOJU. It takes no card of Square. A browser needs Safari
16.4, Chrome 99 or Firefox 101, or a newer one.

## React

```tsx
import { CheckoutHost } from "@kiji-kinetics/checkout/react";

<CheckoutHost
  checkout={checkout}
  checkoutId={checkoutId}
  token={token}
  onResult={show}
/>;
```
