# @purin-labs/checkout

Purin Checkout on your own site. Card numbers stay in the fields of the payment
provider, inside a frame of Purin: no script of a provider runs on your page.

## Before you start

1. In the Portal, open the storefront and add the origin of your site
   (`https://shop.example`). Purin refuses every other site.
2. Note the merchant id and the storefront id.
3. For your server, make an API key in Settings, API keys. Never put it on a page.

## Your page

Your page makes a buyer session, a cart and a quoted checkout with the buyer
routes of the engine. Then it gives the checkout to the frame.

```ts
import { createCheckout } from "@purin-labs/checkout/client";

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
- `headless(options)` gives you the methods, and you draw the list. Put the card
  fields into your page with `mountCardFrame(element)`.

A result in the browser is for your page only. Your server reads the order from
the engine, or gets a signed webhook.

## React

```tsx
import { CheckoutHost } from "@purin-labs/checkout/react";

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
} from "@purin-labs/checkout/server";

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
