---
title: Sous Chef
description: The agent of Kiji Pantry. Where you can ask it, what it can do, and how you keep control.
---

# Sous Chef

Sous Chef is the agent of Pantry. It reads the records of your shop, answers questions and
prepares changes. It works with the rights of the person who asks.

## Where you can ask

- **In Slack.** Name the app in a channel, or send it a direct message. An operator, an admin and an
  owner can ask.
- **In the Portal.** An owner or an admin chooses **Ask** at the top right. Sous Chef knows which page
  you look at. An operator can ask on the [Register](/pantry/selling#the-register).
- **By voice.** You can turn on voice control in the Portal. See [Voice](#voice).
- **From another AI app.** An app such as Claude can read your shop. See
  [Outside apps](#outside-apps).

## What you can ask

| Ask                                              | What comes back                                                |
| ------------------------------------------------ | -------------------------------------------------------------- |
| "What sold out before noon this week?"           | The products, the times and the lost sales                     |
| "What is the margin of the matcha financier?"    | The cost, the price and the margin, from your recipe           |
| "Mark the pear pastry as sold out."              | The change, when your role can do it                           |
| "Ask the butter supplier for next week's price." | A draft of a mail to the supplier, which waits for an approval |
| "Which mails wait for an answer?"                | The list, with a draft for each one if the agent can write it  |
| "Is each fridge cold enough?"                    | The last temperature of each sensor, and its limit             |

## How you keep control

- **Rights.** An admin turns each kind of action on or off, and some kinds can wait for an approval.
  If Sous Chef needs a right that it does not have, it asks for it. An admin answers.
- **Approvals.** A larger change waits for a yes.
  See [how Pantry works](/pantry/how-it-works#_3-a-larger-change-waits-for-a-yes).
- **Limits.** Each run of the agent has a limit for its tokens, its time and its number of
  steps. An admin can change the limits.
- **Memory.** Sous Chef can propose a fact to remember, such as "the oven is off on Monday".
  It uses the fact only after a person accepts it. An admin can read each fact, replace it or stop its use.

## Voice

Voice is off until you turn it on. You then say the wake phrase, or press a key, and speak. It
works in English and Japanese.

- A small model in your browser listens for the wake phrase. No sound leaves the computer
  before it hears the phrase.
- You choose where the words after the phrase go: to a Mac in the shop, or to the cloud. If the Mac does
  not answer, they go to the cloud. The cloud can be outside your country.
- Pantry does not keep the sound.

Pantry answers a short sentence at once: "What needs me today?", "Maple financiers are sold out",
"We close at 3 on Friday" or "We got 10 kilos of flour". Each other sentence goes to Sous Chef.

- **A yes by voice.** For a larger change, Pantry reads the values and gives you a phrase with three
  digits, such as "confirm change 5 6 7". Nothing changes before you say it. Say "no" to refuse.
- **What waits for you.** Say "Read my cards", and answer one after the other.
- **A change back.** "Undo that" takes your last change back, for ten minutes, if the change has an
  undo.
- **Who hears the answers.** Choose the speaker of the shop or your headset. On a speaker, Pantry says
  only what each person of the staff may know. The books and your mail stay on the screen.
- **Some steps need more than a voice.** A new role for a person, for example, ends with a passkey on
  your phone.

## Outside apps

An owner or an admin can let the members use their own AI app with the shop. Open
**Settings › Workspace settings**, look for **Connected apps** and turn it on. The page then gives the
address for the app. We connected Claude and Codex. Other apps that can use an MCP server, such as
ChatGPT, are not tested yet.

- An outside app can only **read**. It cannot change anything.
- It reads with the role of the member who connected it.
- It never gets customer data, mail, chats, pay, the books or Kiji Vault.

## Which AI it uses

You choose the AI account: ChatGPT, Claude or Gemini. See
[Set up your shop](/pantry/get-started#_2-choose-the-ai). If this account stops, Sous Chef stops
and says so. It never uses another account by itself.
