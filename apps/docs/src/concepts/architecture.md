---
title: Architecture
description: The runtime, service, and data boundaries that make up Kiji Pantry.
---

# Architecture

Pantry is Cloudflare-native. `workers/platform` owns the Worker, HTTP routes,
Slack ingress, OAuth, onboarding, D1 migrations, Durable Objects, queues, R2,
KV, and container orchestration. The portal is compiled into Worker assets for
deployment, while its source lives in `apps/portal`.

## Runtime map

```mermaid
flowchart TB
    Portal["apps/portal"] --> Platform["workers/platform\nCloudflare Worker"]
    Slack["Slack ingress"] --> Platform
    OAuth["OAuth callbacks"] --> Platform
    Webhooks["Provider webhooks"] --> Platform

    Platform --> D1["D1"]
    Platform --> DurableObjects["Durable Objects"]
    Platform --> Queues["Queues"]
    Platform --> Storage["R2 and KV"]
    Platform --> Vault["Kiji Vault"]
    Platform --> Pi["Pi, the agent harness"]
    Vault -->|"one credential for each request"| Pi
    Pi -->|"one pinned route"| Models["AI provider"]
    Platform --> Executor["Attachment inspector"]
    Platform --> Authority["Commerce engine"]
```

The platform communicates with other runtimes through authenticated,
versioned APIs and signed observations. No runtime imports another runtime's
database or private source.

## Ownership graph

```mermaid
flowchart LR
    Connector["ConnectorActor\nprovider ingress and delivery"] --> Case["CaseActor\nshared work context"]
    Case --> Session["AgentSessionActor\none durable agent"]
    Session --> Pi["Pi, on one pinned route"]
    Session --> ToolHost["Tool Host"]
    ToolHost --> Policy["Policy and authorization"]
    ToolHost --> Commerce["Typed commerce actions"]
```

`ConnectorActor`, `CaseActor`, and `AgentSessionActor` form the primary durable
ownership hierarchy. A Case may have several connectors and several
independent sessions. A session may have multiple execution attempts.

`AgentSessionActor` owns accepted history, tool authority, checkpoints, budgets,
cancellation, and output receipts.

## Model routes

Each agent turn runs in one harness, Pi, inside the Platform Worker. A Session
pins one model route. The route names who pays for the model and which
credential signs the request.

| Source that the organisation selects | Who pays         | Credential                                   |
| ------------------------------------ | ---------------- | -------------------------------------------- |
| Kiji AI                              | Kiji Kinetics    | A platform secret, never visible to the shop |
| ChatGPT sign-in                      | The organisation | The sign-in, encrypted in Kiji Vault         |
| Claude account                       | The organisation | The sign-in, encrypted in Kiji Vault         |
| OpenAI, Anthropic or Gemini API key  | The organisation | The key, encrypted in Kiji Vault             |

Kiji AI runs on Google Vertex AI and Cloudflare Workers AI. An older OpenRouter
route still exists for models that earlier Sessions pinned. A failed credential or an
empty allowance stops the pinned route. The harness never changes to another
route by itself.

## Repository boundaries

| Area             | Responsibility                                                     | Location                                                      |
| ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- |
| Platform         | Control plane, integrations, actors, and orchestration             | `workers/platform`, the Worker `pantry`                       |
| Foundation       | Tenancy, authority, conversations, the agent runtime, the UI kit   | `foundation/*`                                                |
| Product areas    | Commerce, Café, Kitchen, Books, Inbox, Devices and the others      | `areas/*`, each with a `server` and a `ui` part               |
| Surfaces         | Portal, Slack, email, WhatsApp, voice and outside apps             | `surfaces/*`                                                  |
| Portal           | The build of the merchant UI                                       | `apps/portal`                                                 |
| Commerce engine  | Private catalog, inventory, checkout, order, and fulfillment state | `services/commerce`                                           |
| Ledger           | The double-entry books                                             | `services/ledger`                                             |
| Shared contracts | Provider-neutral contract schemas                                  | `packages/contracts`, `packages/commerce-contracts`           |
| Shop gateway     | Devices and sensors in the shop                                    | `crates/shop-gateway`                                         |
| Attachments      | A container that inspects one message attachment                   | `crates/workspace-executor` and `services/workspace-executor` |

These names describe ownership. They do not imply one deployment per module.
`workers/platform` also has the configuration of five small Workers: they receive Slack
events, send model requests (two exit Workers), run generated code in a sandbox, and
read a 1Password vault.

## Durable storage roles

- D1 stores organisation, control-plane, lifecycle, receipt, and
  migration records owned by the platform boundary.
- Durable Objects serialize actor-owned lifecycle, Case work, session history,
  delivery, and alarms.
- Queues carry durable asynchronous work and recovery paths.
- R2 stores attachments and immutable workspace artifacts at their explicit
  boundaries.
- KV supports bounded platform configuration and caches where the owning
  contract permits it.

Read [Runtime request flow](/concepts/runtime-request-flow) for the sequence
that ties these storage roles together.
