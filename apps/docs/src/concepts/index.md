---
title: Concepts
description: The ownership, authority, commerce, and execution ideas behind Kiji Pantry, for engineers.
---

# Concepts

These pages are for engineers who build or review Pantry. If you run a shop, start with
[How Pantry works](/pantry/how-it-works).

Pantry coordinates a merchant's operating work without becoming an accidental
second source of truth. The platform owns identity, Cases, agent sessions,
governed actions, and receipts. The commerce engine owns commerce facts. Provider adapters terminate external shapes at a typed
boundary.

## The core model

| Concern                              | Pantry's role                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Identity and organisation boundaries | Authenticate the operator, resolve organisation ownership, and bind work to an organisation revision. |
| Conversation and work                | Admit provider input into a ConnectorActor and CaseActor.                                             |
| Agent execution                      | Run durable AgentSessionActors on one agent harness, Pi.                                              |
| Commerce                             | Read the commerce engine and submit typed, governed actions to it.                                    |
| Safety and policy                    | Check exact revisions, approvals, budgets, credentials, and capabilities before execution.            |
| Operations                           | Deliver progress and receipts through Slack and the operator portal.                                  |

## Design principles

1. Every durable fact has one named writer.
2. Provider payloads terminate in adapters and become precise internal types.
3. A Case is the canonical body of related work; a Slack thread is one view of
   that Case.
4. Agent sessions own history and checkpoints. Replaceable executors own
   compute and no durable domain state.
5. High-impact actions use typed policy, authorization, approval, receipt, and
   replay boundaries.
6. Pantry keeps no copy of the records of the commerce engine.
7. Credentials remain opaque outside the trusted platform operation that uses
   them.

## Reading order

- [Architecture](/concepts/architecture) for the component and deployment map.
- [Runtime request flow](/concepts/runtime-request-flow) for the durable work
  sequence.
- [Commerce domain](/concepts/commerce-domain) for the merchant-native model
  of Pantry.
- [Authority and boundaries](/concepts/authority-and-boundaries) for policy,
  providers, credentials, and future machine actions.
- [Glossary](/concepts/glossary) for the terms used across the repository.
