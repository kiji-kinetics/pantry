---
title: How Pantry works
description: The five rules behind each change in Kiji Pantry, for people and for the agent.
---

# How Pantry works

Pantry has five rules. They are the same for a person at the Register, for Sous Chef in
Slack, and for a device in the kitchen.

## 1. One set of records

Each fact has one place. A product has one price, and each menu, order page and margin
reads this price. A board of the Menu Designer never holds a price of its own. So one change
reaches each screen.

## 2. Each action has a person

When you ask Sous Chef for something, it works with **your** rights. If you cannot read the books,
it cannot read them for you. An automation has only the rights that an admin gave to it.

An admin decides what Sous Chef can do. Each kind of action is on or off, and some kinds have a third
choice: Sous Chef prepares the action, and a person approves it.

## 3. A larger change waits for a yes

1. You or Sous Chef propose a change.
2. The proposal waits, with the exact values.
3. The right person approves it.
4. Pantry checks that the record did not change.
5. Pantry runs the change one time and keeps the result.

| Change                                                 | Who says yes         | How long it waits |
| ------------------------------------------------------ | -------------------- | ----------------- |
| A price, a refund, a correction of the stock           | An owner or an admin | 15 minutes        |
| A draft of a mail to a customer                        | An owner or an admin | 72 hours          |
| A right that Sous Chef asks for                        | An owner or an admin | 7 days            |
| Another step that Sous Chef prepared because you asked | You                  | 1 hour            |

- The approval is for the exact values only. If the record changed after the proposal, Pantry
  refuses the change. You then see the new state and decide again.
- For a price, a refund or the stock, the approval in the Portal asks for a new Google sign-in. A
  price can also be approved on the card in Slack.
- A refund always needs an approval.

Small changes of the day, such as **Mark sold out**, need no second person. The person who does them
decides.

## 4. An unclear result is not a success

Sometimes a payment provider or a mail server gives no clear answer. Pantry then says so. It
does not try again by itself, because a second try could pay or send two times. A person
looks at the provider and decides.

## 5. Everything leaves a trace

Each change has a record: who asked, who approved, what ran and what came back. Sous Chef
also learns what became of its proposals, so it does not ask for the same thing again.

## An example

On the last four Saturdays, one tray of black sesame financiers was left at the end of the day.

1. Each evening, a baker closes the day in the Register and counts the leftovers.
2. The bake plan for the next Saturday proposes 24 pieces in place of 36, and gives the reason.
3. The owner chooses **Accept**.
4. On Saturday morning, **Bakes** shows the new number.
5. When the last piece is sold, the menu screens and the order page show it as sold out.

![The bake plan for the next day, with the reason for each change](/screens/bakes.webp)

## Where your data is

- The passwords and keys of your providers are in **Kiji Vault**. They are encrypted. Sous Chef
  and its AI provider never see them.
- When Sous Chef works, the text that it needs goes to the AI provider that you chose.
- Each organisation is separate from each other organisation.

For the engineering view, read [Authority and boundaries](/concepts/authority-and-boundaries).
