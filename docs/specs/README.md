# Specs

A spec describes what is built, for one subsystem. It uses the present tense, and it has no
status log. A plan describes work that is not built, and it stays at the top level of
`docs/`. When the work is in production, move each fact that the code does not show to its
spec, and delete the plan. Git history keeps it.

Work that waits for an outside party, for the owner or for a later decision is in
[the register](../blocked-deferred-tasks.md).

## The layers

```text
surfaces/     portal · slack · email · whatsapp · webhooks · storefront · shop · voice
              outside-apps · docs-site
areas/        commerce · cafe · kitchen · books · inbox · brain · integrations · devices · organisation · billing
foundation/   std · kernel · contracts · tenancy · actor-runtime · authority · connections
              control · operations · agent-tools · agent · conversation · tool-handlers
              collaboration · ui
```

An import may only go down. `pnpm lint:layers` checks it. `scripts/layers.json` gives
each source file its module.

## How to name a document

- A spec has an id: the code of its folder and its number in the folder, for example
  `KIT-03`. A number is never used again. A new spec takes the next number.
- A new comment in code names a spec id.
- An old comment names a plan number. The table below gives its spec.
  `pnpm lint:plan-numbers` fails when code names a number that the table lacks.
- New work gets a plan in `docs/` with the next number, for example Plan 231 or Refactor 20.

## The specs

| Id      | Spec                                                                                   |
| ------- | -------------------------------------------------------------------------------------- |
| FND-01  | [Tenancy and placement](foundation/01-tenancy-and-placement.md)                        |
| FND-02  | [Actor runtime](foundation/02-actor-runtime.md)                                        |
| FND-03  | [Cases, Sessions and conversations](foundation/03-cases-sessions-and-conversations.md) |
| FND-04  | [Agent harness and model routes](foundation/04-agent-harness-and-model-routes.md)      |
| FND-05  | [Messages, attachments and context](foundation/05-messages-attachments-and-context.md) |
| FND-06  | [Identity, policy and approval](foundation/06-identity-policy-and-approval.md)         |
| FND-07  | [Information flow](foundation/07-information-flow.md)                                  |
| FND-08  | [Vault](foundation/08-vault.md)                                                        |
| FND-09  | [Agent tools and screen context](foundation/09-agent-tools-and-screen-context.md)      |
| FND-10  | [Shared drafts](foundation/10-shared-drafts.md)                                        |
| FND-11  | [Contracts](foundation/11-contracts.md)                                                |
| FND-12  | [Operations](foundation/12-operations.md)                                              |
| COM-01  | [Commerce domain](areas/commerce/01-commerce-domain.md)                                |
| COM-02  | [Commerce engine](areas/commerce/02-commerce-engine.md)                                |
| COM-03  | [Providers and the read layer](areas/commerce/03-providers-and-the-read-layer.md)      |
| COM-04  | [Checkout and payments](areas/commerce/04-checkout-and-payments.md)                    |
| COM-05  | [Merchant operations](areas/commerce/05-merchant-operations.md)                        |
| CAFE-01 | [Menus, boards and the order queue](areas/cafe/01-menus-boards-and-the-order-queue.md) |
| KIT-01  | [Orchestration views](areas/kitchen/01-orchestration-views.md)                         |
| KIT-02  | [Physics and equipment models](areas/kitchen/02-physics-and-equipment-models.md)       |
| KIT-03  | [Recipe workflows](areas/kitchen/03-recipe-workflows.md)                               |
| KIT-04  | [Costs and margins](areas/kitchen/04-costs-and-margins.md)                             |
| KIT-05  | [Sell-outs and the bake plan](areas/kitchen/05-sell-outs-and-the-bake-plan.md)         |
| BKS-01  | [Books: the ledger adapter of the shop](areas/books/01-books.md)                       |
| INB-01  | [One Inbox](areas/inbox/01-one-inbox.md)                                               |
| BRN-01  | [Brain](areas/brain/01-brain.md)                                                       |
| INT-01  | [Integrations and connectors](areas/integrations/01-integrations-and-connectors.md)    |
| DEV-01  | [Devices](areas/devices/01-devices.md)                                                 |
| ORG-01  | [Onboarding and lifecycle](areas/organisation/01-onboarding-and-lifecycle.md)          |
| ORG-02  | [Jev from Kiji](areas/organisation/02-jev-from-kiji.md)                                |
| BIL-01  | [Billing](areas/billing/01-billing.md)                                                 |
| PRT-01  | [The Portal](surfaces/portal/01-portal.md)                                             |
| VOX-01  | [Voice control](surfaces/voice/01-voice-control.md)                                    |
| MCP-01  | [Outside apps](surfaces/outside-apps/01-outside-apps.md)                               |
| ENG-01  | [Decision log](engineering/01-decision-log.md)                                         |
| ENG-02  | [Code and repository](engineering/02-code-and-repository.md)                           |
| ENG-03  | [Names](engineering/03-names.md)                                                       |
| ENG-04  | [Testing](engineering/04-testing.md)                                                   |
| ENG-05  | [Traces](engineering/05-traces.md)                                                     |

## Old plan numbers

A row with "The archive" names a plan that is only in
[the archive](https://github.com/seams-tech/pantry-history/tree/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs).
Refactors 1 to 8 are also the numbers of the items of Refactor 15.

| Old number  | Now                                                       |
| ----------- | --------------------------------------------------------- |
| Plan 3      | ENG-01                                                    |
| Plan 9      | COM-03                                                    |
| Plan 12     | FND-08                                                    |
| Plan 13     | The archive                                               |
| Plan 14     | FND-02                                                    |
| Plan 15     | FND-03                                                    |
| Plan 16     | COM-05                                                    |
| Plan 19     | The archive                                               |
| Plan 21     | PRT-01                                                    |
| Plan 22     | COM-01                                                    |
| Plan 23     | COM-05                                                    |
| Plan 24     | Removed                                                   |
| Plan 25     | The archive                                               |
| Plan 25B    | The archive                                               |
| Plan 27     | FND-07                                                    |
| Plan 27B    | The archive                                               |
| Plan 27C    | FND-07                                                    |
| Plan 28     | FND-04                                                    |
| Plan 29     | The archive                                               |
| Plan 30     | The archive                                               |
| Plan 31     | The archive                                               |
| Plan 31B    | COM-05                                                    |
| Plan 32     | The archive                                               |
| Plan 33     | COM-04                                                    |
| Plan 33C    | COM-04                                                    |
| Plan 33D    | COM-04                                                    |
| Plan 34     | The archive                                               |
| Plan 35     | The archive                                               |
| Plan 35B    | The archive                                               |
| Plan 37     | FND-05                                                    |
| Plan 39     | COM-05                                                    |
| Plan 40     | FND-10                                                    |
| Plan 40B    | CAFE-01                                                   |
| Plan 40C    | FND-10                                                    |
| Plan 40D    | The archive                                               |
| Plan 41     | The archive                                               |
| Plan 42     | KIT-01                                                    |
| Plan 42B    | KIT-02                                                    |
| Plan 42C    | The archive                                               |
| Plan 42D    | The archive                                               |
| Plan 42E    | KIT-01                                                    |
| Plan 42F    | KIT-01                                                    |
| Plan 42G    | FND-05                                                    |
| Plan 42H    | FND-03                                                    |
| Plan 42J    | BRN-01                                                    |
| Plan 42K    | BRN-01                                                    |
| Plan 46     | The archive                                               |
| Plan 47     | COM-03                                                    |
| Plan 48     | The archive                                               |
| Plan 50     | The archive                                               |
| Plan 50A    | The archive                                               |
| Plan 52     | The archive                                               |
| Plan 53     | The archive                                               |
| Plan 54     | The archive                                               |
| Plan 54B    | The archive                                               |
| Plan 55     | The archive                                               |
| Plan 55C    | The archive                                               |
| Plan 55F    | The archive                                               |
| Plan 56     | The archive                                               |
| Plan 57     | The archive                                               |
| Plan 60A    | KIT-02                                                    |
| Plan 61     | The archive                                               |
| Plan 61A    | KIT-03                                                    |
| Plan 61B    | The archive                                               |
| Plan 61C    | The archive                                               |
| Plan 61D    | The archive                                               |
| Plan 61E    | KIT-03                                                    |
| Plan 70     | The archive                                               |
| Plan 70B    | The archive                                               |
| Plan 70C    | The archive                                               |
| Plan 70E    | The archive                                               |
| Plan 71     | The archive                                               |
| Plan 72     | The archive                                               |
| Plan 73     | FND-04                                                    |
| Plan 74     | FND-03                                                    |
| Plan 74B    | The archive                                               |
| Plan 75     | FND-04                                                    |
| Plan 76     | COM-02                                                    |
| Plan 76A    | COM-02                                                    |
| Plan 77     | COM-02                                                    |
| Plan 78     | FND-11                                                    |
| Plan 79     | FND-08                                                    |
| Plan 80     | COM-02                                                    |
| Plan 81     | FND-09                                                    |
| Plan 82     | VOX-01                                                    |
| Plan 82B    | Removed                                                   |
| Plan 82C    | VOX-01                                                    |
| Plan 83     | INB-01                                                    |
| Plan 84     | KIT-03                                                    |
| Plan 85     | DEV-01                                                    |
| Plan 86     | KIT-04                                                    |
| Plan 87     | FND-09                                                    |
| Plan 88     | ORG-02                                                    |
| Plan 89     | FND-07                                                    |
| Plan 90     | CAFE-01, COM-04                                           |
| Plan 91     | ENG-03                                                    |
| Plan 92     | ENG-02                                                    |
| Plan 93     | ENG-03                                                    |
| Plan 94     | ENG-02                                                    |
| Plan 95     | FND-06, ORG-01, BIL-01                                    |
| Plan 96     | FND-04                                                    |
| Plan 97     | [Open plan](../plan-97-kitchen-order-screen.md)           |
| Plan 98     | COM-04                                                    |
| Plan 99     | ENG-03                                                    |
| Plan 100    | ENG-03                                                    |
| Plan 101    | PRT-01                                                    |
| Plan 102    | CAFE-01                                                   |
| Plan 103    | CAFE-01                                                   |
| Plan 104    | CAFE-01                                                   |
| Plan 105    | [Open plan](../plan-105-google-maps-agent.md)             |
| Plan 106    | KIT-05                                                    |
| Plan 107    | KIT-01, KIT-02                                            |
| Plan 108    | CAFE-01                                                   |
| Plan 109    | KIT-04                                                    |
| Plan 110    | BKS-01                                                    |
| Plan 111    | FND-10, BKS-01                                            |
| Plan 112    | FND-03                                                    |
| Plan 113    | [Open plan](../plan-113-year-end-and-self-filing.md)      |
| Plan 120    | [Open plan](../plan-120-shop-onboarding-importer.md)      |
| Plan 130    | [Open plan](../plan-130-review-and-reputation-signals.md) |
| Plan 140    | KIT-04                                                    |
| Plan 150    | [Open plan](../gantry/plan-150-lorawan-sensors.md)        |
| Plan 160    | [Open plan](../gantry/plan-160-fairino-fr5-bridge.md)     |
| Plan 170    | COM-04                                                    |
| Plan 180    | [Open plan](../plan-180-apple-pay-and-google-pay.md)      |
| Plan 190    | COM-04                                                    |
| Plan 200    | [Open plan](../plan-200-agentic-native.md)                |
| Plan 210    | ENG-03                                                    |
| Plan 220    | PRT-01, FND-06, FND-12                                    |
| Plan 230    | [Open plan](../plan-230-malleable-pantry.md)              |
| Refactor 1  | The archive                                               |
| Refactor 2  | The archive                                               |
| Refactor 3  | The archive                                               |
| Refactor 5  | The archive                                               |
| Refactor 6  | The archive                                               |
| Refactor 7  | The archive                                               |
| Refactor 8  | The archive                                               |
| Refactor 9  | FND-03                                                    |
| Refactor 10 | ENG-02                                                    |
| Refactor 11 | The archive                                               |
| Refactor 12 | FND-01                                                    |
| Refactor 13 | The archive                                               |
| Refactor 14 | The archive                                               |
| Refactor 15 | The archive                                               |
| Refactor 16 | KIT-02                                                    |
| Refactor 17 | ENG-02                                                    |
| Refactor 18 | KIT-01                                                    |
| Refactor 19 | COM-03                                                    |
