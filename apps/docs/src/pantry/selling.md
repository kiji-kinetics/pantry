---
title: Menus, orders and payments
description: One menu for each screen, one queue for each order, and a clear record of each payment.
---

# Menus, orders and payments

You keep one menu. Pantry shows it on the TV, the kiosk, the table tablet and the phone of
the buyer. Each order goes into one queue, from each place where you sell.

```mermaid
flowchart TB
    Menu["Your menu and prices"] --> Screens["Menu screens"]
    Menu --> Phone["Order page on a phone"]
    Menu --> Register["Register"]
    Phone --> Queue["Order queue"]
    Register --> Queue
    Queue --> Pickup["Ready, then hand over"]
```

## Menu Designer

Open **Menu Designer** to draw a menu. Choose a layout, move the sections and publish. A
design shows the live prices, the live photos and the sold-out marks. It holds no price of its
own, so a new price needs no new design.

![The Menu Designer with four designs: a main menu, an evening menu, a gift menu and an order page on a phone](/screens/menu-designer.webp)

You can keep 12 active designs. Several people can edit one design at the same time.

### Screens

1. Open [pantry.kiji.sh/tv](https://pantry.kiji.sh/tv) in the browser of the TV. It shows a
   six-letter code.
2. In the Menu Designer, open **Screens** and choose **Add a screen**.
3. Type the code within 10 minutes and choose the menu.

A shop can have 40 screens. If the internet stops, the TV keeps the last menu and says that the
prices are not verified.

### Order page

A shop can have an order page at `menu.kiji.sh/<your shop>/`. An owner or an admin first gives the shop
its name for this address. Print the QR code, or put it on a menu screen. A tablet can show the same page as a kiosk at the door or at a table.

- The page shows the menu in sections, with photos and options such as "oat milk".
- It shows the opening hours, and it takes no order outside them. If you saved no hours, it takes each
  order at any time. So set your hours first.
- **Order ahead** lets a buyer choose a later pickup time, up to 14 days ahead, also while the shop is
  closed. An admin turns it on and sets how many orders one time slot takes. **Pause for today** stops
  these orders until midnight.

## The order queue

**Orders › Order queue** shows each order that someone must make. The oldest is first.

![The order queue with four tickets. Two of them are late](/screens/order-queue.webp)

1. Make the order. **Start** is optional. It tells the others that you work on it.
2. Choose **Ready**. The pickup code goes to the pickup screen.
3. Choose **Hand over** when the buyer takes it.

- An order is late after 8 minutes. You can choose 5 or 12.
- **Full screen** makes the queue large, for a tablet in the kitchen. After each tap you
  have 5 seconds to **Undo**.
- **Mark sold out** stops the sale of one item on each menu until midnight.

## The Register

Use the **Register** to type an order at the counter. It takes the items from the same menu.

- **Cash.** The Register gives the change and keeps the amount that the drawer must hold. Ask us to turn
  on cash for your counter: the Portal has no switch for it yet.
- **Card and e-money.** The Register sends the amount to Square, on an iPad or on a Square
  Terminal. Ask us before you buy hardware: we still check these readers with real shops.
- **Close the day.** Count the leftovers and the cash. The [books](/pantry/books) then get the
  entry of the day by themselves.

## Payments online

The buyer pays on a full-screen page in English or Japanese. The money goes to **your** Square
or KOMOJU account, not to Kiji.

| Way to pay                                           | Through          |
| ---------------------------------------------------- | ---------------- |
| Card                                                 | Square or KOMOJU |
| Convenience store (konbini), bank transfer, Pay-easy | KOMOJU           |
| PayPay, Rakuten Pay, Merpay, au PAY, d払い           | KOMOJU           |
| Paidy                                                | KOMOJU           |

The list of a shop depends on what its KOMOJU account allows.

- The order exists only after the provider confirms the payment.
- The page can also take a discount code, a delivery date, a gift message and a noshi (the paper on a
  Japanese gift). Each of these is off until an admin turns it on.
- **Orders › Needs review** lists what a person must look at, such as a payment with no order.
- A refund always needs an approval. See
  [how Pantry works](/pantry/how-it-works#_3-a-larger-change-waits-for-a-yes).
- Pantry cannot send back a konbini, bank transfer or Pay-easy payment. Refund it in the dashboard of
  KOMOJU. Then an owner or an admin records the refund on the page of the order.

## Shipping

**Today** shows the orders to pack. Open an order to print its **Packing slip** with the products and the
delivery date. For a gift, the slip shows no price, and the gift card prints alone.

Pantry buys no shipping label from a carrier yet. Book the parcel with your carrier.
