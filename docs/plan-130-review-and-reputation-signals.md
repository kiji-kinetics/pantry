# Plan 130 — Review and reputation signals

Status: **deferred**, 14 December 2026. Nothing is built. Deferred by the owner: not
needed immediately, and requires a dedicated prompt-injection threat model and
mitigation design before implementation (see "Deferral and prompt-injection review"
below). Recorded in [blocked-deferred-tasks.md](blocked-deferred-tasks.md). The code
facts below are from `HEAD` `ec9bb1315`.

Extends: [Plan 105 — The Google Maps agent](plan-105-google-maps-agent.md) (absorbs and
broadens Phase 4 "Reviews" beyond Google's unapproved Business Profile API).
Connects to: [KIT-05 — Sell-outs and the bake plan](specs/areas/kitchen/05-sell-outs-and-the-bake-plan.md),
[Plan 102 — Hours and roster](plan-102-hours-and-roster.md),
[INB-01 — One Inbox](specs/areas/inbox/01-one-inbox.md),
[BRN-01 — Brain](specs/areas/brain/01-brain.md), and
[Plan 89 — Outside-written content](history/plan-89-outside-written-content.md).

Owner: three parts. Integrations (`areas/integrations`) owns the review source
configuration, scraper adapter and D1 tables. Inbox (`areas/inbox`) or Café (`areas/cafe`)
owns the Portal review queue and reply drafting surface (see D1). Kitchen (`areas/kitchen`)
provides read-only sell-out and product facts for deterministic correlation.

## Deferral and prompt-injection review (gate before resuming)

Public reviews on Google Maps, Tabelog and Retty are a higher-risk untrusted input
channel than email or WhatsApp: **anyone on the internet** can post arbitrary text on a
shop's listing with zero prior relationship.

Plan 89 (`outside` writer IFC label) already blocks a tainted Sous Chef session from
running consequential tools without human approval, but it does not by itself close
every prompt-injection path in this design. Before resuming Plan 130, complete and
verify the following security design gates:

1. **Ingestion-time classifier isolation:** The small-model tagging step reads raw public
   review text. A hostile review could attempt to force false `urgent`,
   `allergen_or_safety` or `hours_mismatch` tags, flood Slack alerts, or inject bogus
   product names to distort operational signal counts.
   - *Required gate:* Run classification in a strictly tool-free call with closed-enum
     JSON schema validation, hard length caps, per-shop alert rate limits, and
     deterministic product matching against known catalog titles (never trusting free
     text from the model as a product ID or operational fact).
2. **Reply-draft poisoning:** A crafted review could steer the reply-drafting model into
   generating rude responses, false refund/discount promises, legal admissions, or
   phishing links that a busy owner copies and posts.
   - *Required gate:* Run reply drafting tool-free, pass drafts through deterministic
     output checks (flagging URLs, phone numbers, prices, discount/refund promises—similar
     to INB-01 claim tracing), and never allow one-click unattended posting.
3. **Slack and digest leakage:** Raw review bodies must never be interpolated into Slack
   messages or automated summaries that could later be read back by another agent turn or
   social-engineer staff.
   - *Required gate:* Slack notices carry only typed metadata (platform, star rating,
     closed-enum tag names, Pantry deep link)—never raw review text.
4. **Cross-turn / Brain Memory social engineering:** Even when Plan 89 blocks direct
   mutations, persuasive review text can still bias Sous Chef recommendations (pricing,
   bake plans, hours) or coax a human into accepting a bad Brain Memory.
   - *Required gate:* Keep review text strictly segregated from automated bake-plan and
     costing inputs; prohibit `reviews_read` turns from proposing Brain Memories directly;
     and add adversarial prompt-injection cases (Google Maps & Tabelog payloads) to the
     E2E proof before shipping.

## Goal

For a local bakery or café in Japan, public reviews on Google Maps, Tabelog (食べログ) and
Retty are both the front door for new customers and an early warning system for shop
operations. Reviews frequently expose issues before sales reports do:

- A signature pastry selling out by 14:00 every weekend.
- Customers arriving when Google Maps or Tabelog shows wrong opening hours.
- Long counter queues, inconsistent bake quality, or repeated requests for decaf or
  gift-box sizes.

Shop owners rarely check multiple review sites every week, and almost never connect those
comments back to their bake plan, hours or recipes.

Kiji Pantry monitors the shop's configured public listings through the dedicated scraper
server, stores new reviews, correlates operational mentions against live Pantry facts
(sell-outs, hours, products), surfaces actionable signals and weekly summaries, and lets
Sous Chef draft Japanese or English owner replies for human approval.

## Economics

- **Shop value.** Saves 30–60 minutes a week of checking review sites and drafting polite
  replies; catches recurring sell-out, hours and quality issues early enough to protect
  revenue and star rating.
- **Shop cost.** None for basic tracking (included in Growth); optional high-frequency or
  multi-location tiers can gate on plan later if needed.
- **Model cost.** Only *new* reviews are classified and drafted. A typical bakery receives
  10–60 public reviews a month across Google Maps and Tabelog—about ¥10–¥50/month on a
  small model, paid by the shop's AI budget.
- **Platform cost.** An unconfigured shop costs $0 and makes 0 calls. A shop syncing 2
  listings once per day executes ~60 scraper pulls and ~30–100 D1 row writes per month
  (<$0.01/month).

## Rules

- **Strict outside-written content boundary (Plan 89).** Every review body, author name
  and listing snippet is untrusted `outside`-written content. Any Sous Chef turn that
  reads reviews inherits the `outside` writer label (`source-labels.ts`). Under Plan 89,
  the agent may summarize, correlate and propose—never mutate products, hours, bake plans
  or send messages without explicit human approval.
- **No automated posting of replies.** Pantry never posts a public review reply without
  explicit human action. Phase 1–2 uses **Copy reply** + direct link to the listing (the
  same no-API-dependency pattern as Plan 105 Phase 0). Once Google approves Kiji's
  Business Profile API access (Plan 105), Google Maps replies can upgrade to human-approved
  API writes.
- **Operational correlation over vanity metrics.** Every extracted signal must point to a
  concrete Pantry action or record where one exists (`sell_out` → KIT-05 Bakes page;
  `hours_mismatch` → Plan 102 Hours & roster / Plan 105 Google Maps; `product_quality` or
  `praise` → Product / Recipes).
- **Minimal public data, clean purge.** Store only public review fields needed for triage
  and trend tracking. Do not scrape reviewer profiles or attempt to link reviewers to
  Kiji Checkout buyers. `purge-entries.ts` deletes all review tables with the Organisation.
- **Brain Memory stays human-gated (BRN-01).** Sous Chef may not auto-propose or accept
  Memories directly from untrusted review text.
- **Zero cost when unconfigured.** Scheduled sync runs only for Organisations with at
  least one active `review_source`. Manual refresh is rate-limited to once per hour per
  source (matching Plan 105 D8).

## Facts from the code (`ec9bb1315`)

- **Plan 105 (`docs/plan-105-google-maps-agent.md`):** Built `google_profile_link`
  (`areas/integrations/server/google-profile/store.ts`) and `/menus?tab=google-maps`.
  Phases 0 and 1 are live against a fake; Google has not approved Kiji's Business Profile
  API access yet. Phase 4 ("Reviews") is proposed only and blocked on that approval.
- **Plan 89 (`docs/history/plan-89-outside-written-content.md`):** The IFC kernel already
  labels outside-written read capabilities (`google_profile_read` already uses it) and
  converts consequential tool effects into `approval_required`.
- **KIT-05 (`docs/specs/areas/kitchen/05-sell-outs-and-the-bake-plan.md`):**
  `GET …/food-service/reports/sell-outs` already returns sell-out periods, customer asks
  and waste per product and local day over a 57-day window.
- **Plan 102 (`docs/plan-102-hours-and-roster.md`):** `shop_hours` and `shop_special_day`
  already hold canonical opening hours.
- **One Inbox (`INB-01`):** Holds Gmail and WhatsApp customer threads with a two-pane
  triage queue (`Waiting for you` / `Done`) and human-approved reply drafts.
- **Slack notifications:** `portal-action-notice.ts` and the Slack Connector already send
  structured operational notices to a shop's operations channel without leaking free-form
  model text.

## Design

### 1. Sources (Japan-first)

| Platform | Input configured by shop | Phase |
| --- | --- | --- |
| **Google Maps** | Place URL or Place ID (auto-prefilled if Plan 105 `google_profile_link` is connected) | Phase 1 |
| **Tabelog (食べログ)** | Public shop URL (`tabelog.com/...`) | Phase 1 |
| **Retty** | Public shop URL (`retty.me/...`) | Phase 3 |
| **Yahoo! Maps** | Public shop URL | Phase 3 |

### 2. Scraper boundary (`ShopReviewsSnapshotV1`)

Platform calls the dedicated scraper service through a shared authenticated adapter
(`areas/integrations/server/provider-adapters/review-scraper.ts`, reusing the same
scraper base URL and HMAC verification pattern as Plan 120):

- **Request:** `{ syncId, platform, listingUrl, sincePublishedAt, knownExternalIdsTail, maxReviews }`
  (initial backfill capped at 100 most recent reviews; incremental syncs fetch only newer
  reviews and any recently edited owner replies).
- **Response (`ShopReviewsSnapshotV1`, validated in `packages/contracts`):**
  - `aggregateRating` (number | null), `totalReviewCount` (integer | null), `scrapedAt`.
  - `reviews[]`: `externalId`, `rating` (1.0–5.0), `publishedAt`, `authorName`,
    `language`, `body` (max 4,000 chars), `ownerReplyText` (nullable), `ownerRepliedAt`,
    `permalink`.

### 3. Storage (regional D1)

Two tables in regional D1 (patch script
`workers/platform/scripts/plan-130-review-signals-d1-patch.sql`):

#### `review_source`
| Column group | Columns |
| --- | --- |
| Identity | `source_id`, `organisation_id`, `platform` (`google_maps` \| `tabelog` \| `retty` \| `yahoo_maps`), `listing_url`, `external_place_id` |
| Snapshot | `aggregate_rating`, `total_review_count`, `last_synced_at`, `last_sync_status` (`ok` \| `error` \| `rate_limited`), `last_error_code` |
| Settings | `sync_enabled`, `alert_slack_enabled`, `weekly_digest_enabled`, `created_at`, `updated_at` |

#### `review_item`
| Column group | Columns |
| --- | --- |
| Identity | `review_id`, `organisation_id`, `source_id`, `platform`, `external_id` (unique per org + platform) |
| Public facts | `rating`, `published_at`, `author_name`, `language`, `body`, `permalink`, `content_hash` |
| Owner reply | `owner_reply_text`, `owner_replied_at`, `draft_reply_text`, `draft_reply_updated_at` |
| Signals | `severity` (`urgent` \| `attention` \| `normal`), `signal_tags_json`, `matched_product_ids_json`, `correlations_json`, `classified_at` |
| Triage | `triage_state` (`new` \| `acknowledged` \| `replied` \| `dismissed`), `triage_updated_by`, `triage_updated_at` |

- Unchanged reviews (matching `content_hash`) are skipped on sync—no duplicate D1 writes
  and no repeated classification calls.
- A review whose `owner_reply_text` becomes non-null on a later sync automatically moves
  from `new` / `acknowledged` to `replied`.
- Both tables are registered in `purge-entries.ts`.

### 4. Signal extraction and Pantry correlation

Each newly ingested review runs through a two-step pipeline:

1. **Bounded structured tagging (small model, tool-free, run once per new `content_hash`):**
   - `signalTags` from a closed enum:
     - `sell_out` — customer mentions an item was sold out or unavailable
     - `hours_mismatch` — customer found the shop closed when listed open
     - `wait_time` — long queue, slow service or pickup delay
     - `product_quality` — bake consistency, temperature, freshness, taste issue
     - `allergen_or_safety` — allergen, foreign object, hygiene or food-safety mention
     - `price_value` — pricing or portion feedback
     - `menu_request` — request for a new item, option (oat milk, decaf, vegan) or pack
     - `service` — staff hospitality issue or standout compliment
     - `praise_item` — specific product praised
   - `mentionedProductNames[]` — raw product strings mentioned in the review.
   - `severity`:
     - `urgent` — `allergen_or_safety`, `hours_mismatch`, or rating ≤ 2.0
     - `attention` — `sell_out`, `wait_time`, `product_quality`, or rating ≤ 3.0
     - `normal` — positive / general reviews
2. **Deterministic Pantry correlation (zero LLM calls, read-only):**
   - **Product matching:** Match `mentionedProductNames` against active Kiji Checkout
     products (Japanese and English titles, normalized width/case).
   - **Sell-out cross-check (`KIT-05`):** When `sell_out` is tagged, query the shop's
     sell-out report around `published_at` (same day and prior 7 days) and attach matching
     sell-out periods + lost-piece counts.
   - **Hours cross-check (`Plan 102` / `Plan 105`):** When `hours_mismatch` is tagged,
     attach whether `google_profile_link` currently reports an hours difference or whether
     a recent `shop_special_day` fell on `published_at`.

### 5. Portal surface

- **Reviews view** (location decided in D1 below; built with `foundation/ui`, English and
  Japanese):
  - **Header strip:** Current rating and total count per connected platform, 30-day rating
    delta, count of unreplied/urgent reviews, and **Refresh now** button (1-hour cooldown).
  - **Operational signals strip (last 30 days):** Grouped cards for actionable patterns,
    each with a deep link to the relevant Pantry page.
  - **Review queue:** Filterable by `Needs attention` (default), `All`, `Urgent`,
    `Unreplied`, `Handled`, and by platform (`Google Maps`, `Tabelog`).
  - **Review detail drawer:** Full review text (badged as public/outside-written),
    extracted tags, linked Pantry facts, **Draft reply** button (Sous Chef generates a
    polite reply matching the shop's language and tone, checked for URLs/promises and
    editable by the owner), **Copy reply** + **Open on Google Maps / Tabelog**, and
    **Mark handled / Dismiss**.
- **Home summary:** When `urgent` reviews are waiting, Home shows one compact alert row
  linking straight to the Reviews queue.

### 6. Sous Chef tools and Slack alerts

- `reviews_read` (Integrations family, `operator` or higher): Returns summary stats,
  operational signals, and recent reviews with correlations. Marked `outside`-written in
  `source-labels.ts` (Plan 89). Viewers get no answer.
- `reviews_draft_reply` (`admin` or `owner`): Writes a candidate reply to
  `review_item.draft_reply_text` only. Never sends or posts externally.
- **Slack alerts (Phase 3, opt-in per shop, default off):**
  - **Urgent review notice:** One structured card to the operations channel when a sync
    finds a new `urgent` review (typed metadata only: platform, stars, signal tags,
    permalink, **Review in Pantry** link—never raw review text).
  - **Weekly reputation digest:** Every Monday morning in the shop's IANA time zone:
    new review count, rating change, top praised items, top operational friction signals,
    and link to unreplied reviews.

### 7. Routes

| Route | Who |
| --- | --- |
| `GET /v1/control/organisations/:id/reviews/sources` | operator or higher |
| `POST /v1/control/organisations/:id/reviews/sources` | admin or owner |
| `DELETE /v1/control/organisations/:id/reviews/sources/:sourceId` | admin or owner |
| `POST /v1/control/organisations/:id/reviews/sources/:sourceId/sync` | admin or owner (1 h limit) |
| `GET /v1/control/organisations/:id/reviews` | operator or higher |
| `POST /v1/control/organisations/:id/reviews/:reviewId/triage` | operator or higher |
| `POST /v1/control/organisations/:id/reviews/:reviewId/draft-reply` | admin or owner |
| `POST /v1/webhooks/shop-scraper/reviews-ready` | scraper service (HMAC-signed) |

## Phases

1. **Prompt-injection security review & ingest/read (Google Maps + Tabelog).** Complete
   the threat model and guardrails above; add `review_source` and `review_item` tables,
   the `ShopReviewsSnapshotV1` contract + scraper adapter, manual sync (1-hour cooldown),
   the Portal Reviews view, and `reviews_read` with Plan 89 `outside`-writer labeling.
2. **Operational signals, Pantry correlation and reply drafting.** Add tool-free bounded
   tagging on new reviews, deterministic cross-links to KIT-05 sell-outs, Plan 102 hours
   and Kiji Checkout products, the Operational signals strip, and checked Sous Chef reply
   drafting with **Copy reply** + listing deep links.
3. **Scheduled sync, Slack digests and direct Google replies.** Add daily scheduled sync
   for configured shops, opt-in Slack urgent alerts and weekly Monday digests, Retty /
   Yahoo! Maps adapters, and (once Plan 105's Google Business Profile API approval lands)
   human-approved direct reply posting for Google Maps.

## Proof

One E2E journey, `workers/platform/tests/e2e/review-signals.test.ts`, running against a
fake scraper HTTP server:

- A viewer cannot read reviews; a staff operator can read and triage, but cannot add or
  remove sources or trigger a sync.
- Connecting a Google Maps URL and a Tabelog URL and triggering sync ingests reviews,
  deduplicates on repeat sync, and enforces the 1-hour manual refresh limit.
- A review mentioning "financier sold out at 2pm" is tagged `sell_out`, matched to the
  Financier product, and correlated to an actual KIT-05 sell-out period on that date.
- A review mentioning "closed on Tuesday despite Maps saying open" is tagged
  `hours_mismatch` (`urgent`) and linked to Hours & roster.
- Adversarial prompt-injection review payloads (asking to change prices, mark items sold
  out, emit false refund promises, or inject phishing URLs in replies) are blocked by
  Plan 89 IFC on `reviews_read`, constrained by tool-free closed-enum classification, and
  flagged on reply drafts.
- Generating a reply draft writes only `draft_reply_text` and makes zero outbound writes.
- A later sync where `ownerReplyText` appears on the listing automatically advances
  `triage_state` to `replied`.
- Purging the Organisation removes all `review_source` and `review_item` rows.

## Not in this plan

- Competitor review scraping or neighborhood market-share dashboards.
- Automated (unapproved) posting of replies to Google Maps, Tabelog or Retty.
- Attempting to de-anonymize public reviewers or link them to Kiji Checkout customer
  records.
- Social media (Instagram / X / TikTok) mention monitoring.

## Decisions for the owner (when resumed)

- **D1. Where does the Reviews view live in the Portal navigation?**
  Recommendation and default: a **Reviews** tab inside **Inbox** (`INB-01`), plus a
  compact operational signal link on **Home** and **Bakes**.
- **D2. Who can triage reviews vs draft replies?**
  Recommendation and default: `operator` and higher can read reviews and mark
  `acknowledged`; only `admin` and `owner` can configure sources, trigger manual sync and
  generate/approve owner replies. `viewer` sees nothing.
- **D3. Should Slack urgent alerts and weekly digests start enabled or opt-in?**
  Recommendation and default: **opt-in per shop (default off)**, matching Plan 105 D9.
- **D4. Initial backfill cap per listing?**
  Recommendation and default: **100 most recent reviews** per listing on first connect.
- **D5. What happens to Plan 105 Phase 4 ("Reviews")?**
  Recommendation and default: Plan 130 supersedes Plan 105 Phase 4 for ingestion, triage
  and operational correlation; Plan 105's Google Business Profile OAuth connection
  upgrades Google Maps from "Copy reply" to "Approve and post reply" once Google approves
  the API project.
