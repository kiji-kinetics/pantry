---
title: Authority and boundaries
description: How Kiji Pantry keeps provider authority, agent power, credentials, and safety responsibilities separate.
---

# Authority and boundaries

Pantry coordinates work across systems. It does not silently become the source
of truth for every system it can reach.

## One authority per resource

Each fact has one system of record:

| State                                                         | System of record                                |
| ------------------------------------------------------------- | ----------------------------------------------- |
| Products, inventory, orders, and fulfillment                  | Kiji Checkout                                   |
| Low-stock cues and the counter pieces of Kitchen              | Pantry, from the signed feed of the engine      |
| Cases, sessions, proposals, approvals, policies, and receipts | Pantry                                          |
| Payment execution                                             | Square, KOMOJU or the selected payment provider |
| Merchant-agent instructions and skills                        | Sous Chef, installed by Platform                |
| Provider credentials and sign-ins                             | Kiji Vault                                      |

Pantry keeps no copy of the products, the stock or the orders. It asks the commerce
engine, and it follows the signed feed of the engine for the facts that it acts on.
There is no dual-write mode. An action names the revision that it read, and a changed
record refuses it.

## Human, agent, and machine actions

Human operators, agent sessions, and robot adapters use the same typed
boundary:

```text
request identity
  -> organisation and conversation authority
  -> capability and policy decision
  -> approval when required
  -> exact resource and revision
  -> idempotency identity
  -> trusted execution
  -> durable receipt and replayable observation
```

The actor kind changes the source of authority evidence. It does not remove
the resource revision, policy, approval, budget, receipt, or replay checks.

## Credential boundary

Raw provider credentials never enter generated code, prompts, transcripts,
checkpoints, or executor storage. The trusted platform resolves an opaque
credential reference for one authorized operation, injects it into that
operation, and records metadata-only audit state.

No function gives a secret from a handle alone. Each purpose, such as a provider
action, a webhook or a model key, has its own resolver. It gives the secret only when
the current rows of the organisation agree. Missing keys, corrupt ciphertext, and
ambiguous scope fail closed.

The credentials of Kiji AI are platform secrets. No shop, agent or tool can read
them.

## Devices, robots and safety

The shop gateway enrolls devices and reports their state to Pantry. Pantry owns
enrollment, capability grants, task identity, approvals, telemetry
normalization, and receipts. A gateway dials out to Pantry, and it accepts named
tasks only. No API of Pantry accepts a raw motion command.

A certified machine's local safety controller owns emergency stop, guarding,
interlocks, speed limits, and safe stop behavior. A remote pause is an operating
control. It cannot bypass local machine safety authority. No physical robot works
through Pantry today: the only robot controller is a simulator. See
[Robots and safety](/gantry/robots).

## Provider edge

Provider APIs, webhooks, and external identity claims are untrusted boundary
inputs. Pantry validates and normalizes them once, then passes precise domain
values into core logic. A provider capability gap remains an explicit branch;
the platform does not infer support from a display name, URL, or partial
payload.
