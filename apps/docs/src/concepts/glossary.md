---
title: Glossary
description: Terms that the engineering pages of Kiji Pantry and Kiji Gantry use.
---

# Glossary

### AgentSessionActor

The durable actor that owns one agent's accepted history, checkpoints, turns,
budget, and event stream inside a Case.

### BakeryTask

One bakery operation in a production schedule or a native workcell run, such as
a process step, a transfer, or a handoff. It belongs to bakery orchestration and
is unrelated to a Case or a HarnessTask.

### Case

The provider-neutral body of related work. A Case owns shared context,
assignments, accepted proposals, and its durable output outbox.

### CaseContextCollection

A record that relates selected evidence and Cases concerning the same matter,
such as a purchase request, its supplier emails, and a delivery exception. It
stores references and relationship metadata. Source owners keep the content,
and linking evidence grants no access. `OrganisationActor` stores collections.

### CaseContextDiscovery

The optional feature that finds permitted candidate evidence, evaluates whether
it concerns the same matter, and proposes or attaches it to a
CaseContextCollection. Connectors schedule it and `OrganisationActor` owns its
configuration, evaluation records, and relationship review.

### ConnectorActor

The durable actor that admits provider ingress, owns delivery and retry state,
and settles provider receipts.

### Conversation window

WhatsApp's provider grouping for one customer's active support exchange. It
bounds when a reply may be sent. It is not a CaseContextCollection.

### Commerce authority

The system of record for the commerce facts of an organisation: Kiji Checkout, on the
commerce engine.

### Commerce Read Layer

The readers of commerce facts. They ask the commerce engine, and Pantry keeps no copy of
its records.

### Contracts

The shared language of the system: TypeBox schemas in `packages/contracts` and
`packages/commerce-contracts`.

### Harness

The agent runtime inside `AgentSessionActor`. Pantry has one harness, Pi. A Session
pins one model route: Kiji AI, a ChatGPT sign-in, a Claude account, or the
organisation's own OpenAI, Anthropic or Gemini API key. A route never changes to
another route by itself.

### HarnessTask

Work that an agent harness identifies or continues, carried by
`HarnessTaskContinuation`. It belongs to the harness and session components.

### Organisation

The customer isolation scope. An Organisation owns membership, roles, shared
configuration, credentials, budgets, and placement. `OrganisationActor` holds
its organisation-wide state. Users, merchants, shops, workspaces, provider
accounts, and Cases are separate concepts within it.

### Kiji Pantry

The bakery operating system: governed operations for café and bakery
production and commerce. Its product areas include Kitchen, Café, and Commerce.

### Kiji Gantry

The devices, the sensors, the simulator and, later, the robots of a kitchen. In the
Portal it is the Gantry part of the sidebar.

### Kiji Vault

The encrypted store of provider credentials and sign-ins.

### Kiji Checkout

The built-in commerce that people see: checkout pages, the QR order page, and
the Register. The commerce engine in `services/commerce` runs it.

### Shop gateway

The program on a computer in the shop that joins the devices of the shop to Pantry. It
dials out, and the shop opens no port.

### Sous Chef

The merchant-principal agent behavior: operating work through the Cases,
tools, policies, and approvals of Pantry. Its instructions and skills live in
`areas/commerce/server/data/merchant-agent-skills.ts`.

### Workspace executor

The container that inspects one message attachment. It has no internet access, it holds
no Case or commerce state, and it ends after each call.
