# @kiji-kinetics/checkout

Kiji Checkout on your own site. Card numbers stay in the fields of the payment
provider, inside a frame of Kiji Kinetics: no script of a provider runs on your page.

## Before you start

1. In the Portal, open the storefront and add the origin of your site
   (`https://shop.example`). Kiji refuses every other site.
2. Note the merchant id and the storefront id.
3. For your server, make an API key in Settings, API keys. Never put it on a page.

## Your page

Your page makes a buyer session, a cart and a quoted checkout with the buyer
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
- `mount(element, options)` puts the checkout into your page.
- `headless(options)` gives you the methods, and you draw the list. It starts when
  you put the frame into your page with `mountCardFrame(element)`. An `order` event
  says that the order changed: draw it again before the buyer pays.

A result in the browser is for your page only. Your server reads the order from
the engine, or gets a signed webhook.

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

## Your server

```ts
import {
  createCommerceServer,
  verifyWebhook,
} from "@kiji-kinetics/checkout/server";

const commerce = createCommerceServer({ merchantId, apiKey });
const order = await commerce.readOrder(orderId);

const event = await verifyWebhook({
  body: await request.text(),
  headers: request.headers,
  secret,
});
if (event === null) return new Response(null, { status: 400 });
```

The engine can post an event again. Use `eventId` to handle it one time.
