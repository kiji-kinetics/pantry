---
title: Service map
description: The concrete repository layout for the current Kiji Pantry runtime and commerce modules.
---

# Service map

```text
pantry/
├── workers/
│   └── platform/              # The Worker "pantry" and five small Workers
├── foundation/                # Tenancy, authority, agent runtime, UI kit
├── areas/                     # Commerce, Café, Kitchen, Books, Inbox, Devices...
├── surfaces/                  # Portal, Slack, email, WhatsApp, voice, outside apps
├── apps/
│   ├── docs/                  # This VitePress application
│   ├── portal/                # The build of the merchant UI
│   └── storefront/            # The shop and the QR order pages
├── services/
│   ├── commerce/              # Commerce engine: private commerce authority
│   ├── ledger/                # Double-entry books
│   ├── shop-gateway/          # Install files of the gateway in the shop
│   ├── shop-voice/            # Speech on a Mac in the shop
│   └── workspace-executor/    # Inspects message attachments
├── packages/                  # Contracts, clients and shared models
├── crates/                    # Rust: shop gateway, sensors, executor, simulation
├── docs/                      # Specifications, plans, evidence, runbooks
└── scripts/                   # Lints, builders, deploy and acceptance scripts
```

## Runtime ownership

| Runtime            | Owns                                                                             | Communicates through                                             |
| ------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Platform           | Organisation control plane, actors, connectors, tools, and orchestration         | Worker bindings, queues, D1, Durable Objects, authenticated APIs |
| Commerce engine    | Private commerce authority and merchant-scoped transactions                      | Versioned private API and signed observations                    |
| Shop gateway       | The devices and sensors of one shop, and a journal of robot tasks and print jobs | One outbound encrypted connection to Platform                    |
| Workspace executor | The inspection of one message attachment                                         | One request and one answer, with no internet access              |

Sous Chef runs inside Platform; its instructions and skills live in
`areas/commerce/server/data/merchant-agent-skills.ts`.

The portal and docs apps are browser surfaces. They do not receive private
runtime database access or raw provider credentials.

`AgentSessionActor` in the Platform keeps the authoritative history, tools,
checkpoints, budgets, and receipts of each agent. The model routes are in
[Architecture](/concepts/architecture#model-routes).
