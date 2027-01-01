# Plan 130 — Review and reputation signals

Status: deferred by the owner on 14 December 2026. Nothing is built. Before the work
starts, finish a prompt-injection threat model and the four gates below.
[The register](blocked-deferred-tasks.md) holds the entry.

## Goal

Public reviews on Google Maps and Tabelog show a problem before the sales reports do: a
product that sells out by 14:00, wrong opening hours on a listing, a long queue. A shop
owner seldom reads several review sites, and almost never compares a review with the bake
plan or the hours.

Pantry collects the new reviews of the listings that the shop names. It compares them with
the facts of the shop, shows what needs an action, and drafts a reply that a person posts.

## The four gates

Anyone on the internet can write a review, with no earlier contact with the shop. The
label for outside-written content (FND-07) makes an agent ask before a step that matters.
That label alone does not cover the four paths below.

1. **Classification.** A review can try to force a false tag or many alerts. Classify it in
   a call with no tools, with a closed list of tags, a limit on the length and a limit on
   the alerts of a shop. Match a product name against the catalog with code. Never take an
   id or a fact from the model.
2. **Reply drafts.** A review can try to put a promise, a legal statement or a link into
   the draft. Write the draft in a call with no tools. Check it with code for links, phone
   numbers, prices, refunds and discounts. Never post a reply with one press and no review.
3. **Slack and summaries.** A message holds typed facts only: the site, the stars, the tags
   and a link to Pantry. It never holds the text of a review.
4. **Later turns.** Review text never enters the bake plan, the costs or a Memory of Brain.
   A turn that read reviews proposes no Memory. The journey includes hostile reviews of
   both sites.

## Rules

- Pantry posts no reply by itself.
- Store the public fields of a review only. Read no profile of a reviewer, and never link a
  reviewer to a buyer. The purge of an Organisation erases the reviews.
- A shop with no listing costs nothing. Pantry reads a listing at most one time in an hour
  on request, and a schedule runs only for a shop that turned it on.
- Classify only a new or a changed review. A read that finds the same reviews writes
  nothing.

## Design

- **Sources.** The public address of the shop on Google Maps and on Tabelog. Retty and
  Yahoo! Maps come later. The external scraper service of
  [Plan 120](plan-120-shop-onboarding-importer.md) reads the pages and returns a signed
  answer with limits. Google's own API can replace it for Google Maps after Google approves
  Kiji ([Plan 105](plan-105-google-maps-agent.md)).
- **Records.** Two regional tables: one row for each listing, and one row for each review
  with its tags, its state and its reply draft.
- **Tags.** Sold out, wrong hours, waiting time, product quality, allergen or safety,
  price, menu request, service, praise. An allergen, wrong hours or two stars or fewer is
  urgent.
- **Comparison, with code only.** "Sold out" shows the sell-outs of that day and the 7 days
  before (KIT-05). "Wrong hours" shows the special days of the shop (CAFE-01) and the
  differences of the Google profile (INT-01).
- **Page.** The reviews that need attention, the facts beside each one, **Draft reply**,
  **Copy reply**, and a link to the listing. A person posts the reply on the site. For
  Google Maps, a write with the person's approval can come after Google approves Kiji.
- **Agent.** One read with the label for outside-written content, and one operation that
  saves a reply draft. Neither sends anything.

## Phases

1. The four gates, the two sources, a read on request, the page and the agent's read.
2. The tags, the comparison and the reply drafts.
3. The daily read, the opt-in messages in Slack, more sites, and the reply through Google.

The journey uses a fake scraper. It proves the roles, that a repeated read writes nothing,
the limit of one read in an hour, the comparison with a real sell-out, and that each
hostile review changes no fact and sends nothing.

Not in this plan: reviews of competitors, replies with no approval, and social media.

## Decisions for the owner, when the work starts

- **Where is the page?** Recommendation and default: a tab of Inbox, with one line on Today
  when an urgent review waits.
- **Who does what?** Recommendation and default: an operator reads and marks a review as
  handled. An admin or the owner sets the listings and drafts replies. A viewer sees
  nothing.
- **Are the Slack messages on?** Recommendation and default: off until the shop turns them
  on.
- **How many old reviews does the first read take?** Recommendation and default: the newest
  100 of each listing.
