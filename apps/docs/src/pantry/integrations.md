---
title: Integrations
description: The services that Kiji Pantry connects to, what each one does, and how to connect it.
---

# Integrations

Pantry connects to the accounts that you already have. The accounts stay yours. An admin connects
them in **Settings › Integrations**. Only the owner can sign in with ChatGPT.

| Service                 | What Pantry does with it                                             | How you connect it                                                                                        |
| ----------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Slack                   | Sends the alerts and the receipts. The staff ask Sous Chef there     | Sign in to Slack                                                                                          |
| ChatGPT, Claude, Gemini | Runs [Sous Chef](/pantry/sous-chef)                                  | Sign in, or give an API key                                                                               |
| Square                  | Card payments online and at the counter                              | Sign in to Square                                                                                         |
| KOMOJU                  | Cards, konbini, bank transfer, PayPay and other ways to pay in Japan | Give the keys, put the webhook address in KOMOJU, then turn on each way to pay in **Settings › Checkout** |
| Gmail                   | Mail in the [Inbox](/pantry/inbox)                                   | Sign in to Google                                                                                         |
| Google Drive            | Files that Sous Chef can read for you                                | Sign in to Google                                                                                         |
| WhatsApp                | Messages in the Inbox                                                | Not open to shops yet                                                                                     |
| Devices and sensors     | Temperature, doors, faults and alerts                                | [Add a gateway](/gantry/devices)                                                                          |

## How the keys are kept

- Each password, key and sign-in goes into **Kiji Vault**, encrypted.
- Nobody can read a key again after you save it. You can replace it or remove it.
- Sous Chef never sees a key. Pantry uses the key for one request, after it checks the rights.

## When a connection stops

The page of the service says that the connection stopped, and why. Choose to connect again. Pantry
tests the new sign-in first, and then uses it in place of the old one.

Work that needs the service waits. Pantry does not send a payment or a mail a second time by
itself.

## Remove a connection

An admin can stop a service at any time. Pantry then stops the use of its key at once. The key stays
encrypted in Kiji Vault, where nothing can use it, until the organisation is deleted. For KOMOJU, the page
can only replace the keys, so also end the old keys in the dashboard of KOMOJU.

The records that came from the service, such as old orders, stay.

## Let your own AI app read the shop

An app such as Claude can read Pantry. See
[Outside apps](/pantry/sous-chef#outside-apps).
