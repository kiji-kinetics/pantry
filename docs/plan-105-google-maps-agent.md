# Plan 105 — The Google Maps agent

Status: open. Pantry reads the Google Business Profile of a shop and compares it with
the shop's own facts (INT-01). Pantry writes nothing to Google. The write waits for
Google to approve the Google Cloud project of Kiji.

## Goal

A customer finds a café on Google Maps first. A wrong name, wrong hours or a missing
order link there costs the shop a visit. Pantry corrects the profile of the shop after a
person approves the exact change.

## What the open part builds on

- The Google Maps sheet of the Menu Designer page (`?tab=google-maps`) shows the values to
  copy by hand, the state of the connection and each difference. `google_profile_read`
  gives the agent the same answer.
- The adapter is
  `areas/integrations/server/provider-adapters/google-business-profile.ts`. It has the
  reads and no write. The domain functions and the comparison are in
  `areas/integrations/server/google-profile/`.
- The hours are `shop_hours` and `shop_special_day`. The operation `shop_hours.change`
  saves them (CAFE-01).
- The operations `google_profile.location_set` and `google_profile.disconnect` have the
  capability `integration.google_profile.change`.
- The scope `business.manage` already lets an app read and change the profile. Google has
  no scope that only reads, so the write needs no new consent.
- The journey `google-profile` uses a fake of Google. No call went to the real Google
  Business Profile APIs yet.

## Step 1: the access of Google

Only the owner of Kiji can send the application. Google's conditions, read on 1 January
2027 at `developers.google.com/my-business/content/prereqs`:

- The applicant manages a Google Business Profile that is verified and active for 60 days
  or more. It can be the applicant's own shop or office, or the profile of a client.
- A website represents the business of that profile.
- The email of the application is an owner or a manager of that profile.

If no such profile exists, verify one as soon as the shop has an address. Apply 60 days
later. The office of Kiji Kinetics also qualifies, if its profile is verified and has
`kiji.sh` as its website.

Steps for the owner:

1. In Google Cloud, open the project of the Kiji sign-in. Copy its **Project Number** from
   the Dashboard.
2. Open `support.google.com/business/contact/api_default` with the Google account that
   manages the profile. Choose **Application for Basic API Access**.
3. Give the project number, the profile, the website `https://kiji.sh` and the use case
   below.
4. Read the quota of the Business Profile APIs in the project. 0 QPM (queries per minute)
   is not approved, and 300 QPM is approved. Google also sends an email.
5. After the approval, enable My Business Account Management, My Business Business
   Information, My Business Place Actions and Google My Business.
6. Add the scope `https://www.googleapis.com/auth/business.manage` to the consent screen.
   Google can ask for a verification of the app for it.
7. Make an OAuth client with the redirect address
   `<public origin>/v1/control/providers/google_business_profile/callback`. Put its id and
   its secret into the Wrangler secrets `GOOGLE_PROFILE_OAUTH_CLIENT_ID` and
   `GOOGLE_PROFILE_OAUTH_CLIENT_SECRET`.

The use case, to paste:

> Kiji Pantry is the operating system of a bakery café. The owner of a shop signs in with
> Google and links the Business Profile of their own shop. Pantry reads the name, the
> regular hours, the special hours, the website and the order links of that one location,
> at most one time in an hour, and shows the owner each difference from the facts that the
> shop keeps in Pantry. When the owner saves new opening hours or a holiday in Pantry,
> Pantry updates the regular hours and the special hours of that location with
> `locations.patch`. A change that the assistant of Pantry proposes waits for the owner's
> approval. Pantry does not post, answer reviews, or manage any other location.

After step 7, sign in one time with a real location. That sign-in is the proof that Google
answers like the fake.

## Step 2: correct the profile

- A save of changed hours sends the regular hours and the special days to Google with one
  `locations.patch`. Its `updateMask` names `regularHours` and `specialHours` only.
- The sheet gets **Send to Google** for one difference: the hours, the special days or the
  order link. The order link goes to the place action links of the location.
- Pantry keeps one receipt for each write: the values that it sent and the answer of
  Google.
- The page shows one of three states: up to date, not updated, or failed with **Try
  again**. If Google refuses, the saved hours of Pantry stay.
- Google can review an edit before it shows it. So "sent" is not "shown": the next read
  decides if a difference stays.
- Google gets the hours and the order link of the shop. It gets no name of a person and no
  shift.
- A write is an effect outside Pantry. The button of a person is the approval. An agent
  asks with a card that shows the exact hours.
- Build each write as an operation (FND-12) whose content reaches `outside`. If it needs a
  new capability, add it to `capability-catalogue.ts` and apply
  `node scripts/capability-policy-backfill-sql.mjs` before the release.
- Add no cron trigger, no alarm and no poll. The limit of one read in an hour stays.

The journey extends `google-profile`. A save gives one patch with the exact hours, and the
same save again gives no second patch. A refusal keeps the hours and shows the failed
state. An agent's change reaches Google only after the approval. Before the release, run
one simple journey on the real profile of the owner's shop.

## Step 3: tell the person

When a read finds a new difference, Sous Chef says so one time in Slack. Pantry still reads
only when a person or a turn asks.

Reviews are not in this plan. [Plan 130](plan-130-review-and-reputation-signals.md) owns
them.

## Decisions for the owner

- **Does a save update Google with no second question?** Recommendation and default: yes
  for a person, because the button says **Save and update Google Maps**. An agent always
  asks.
- **Where is the sheet?** Recommendation: move it to the Hours & roster page together with
  step 2, because the hours are there. Default: it stays on the Menu Designer page until
  then.
- **Which name does Pantry compare?** Default: the name of the Organisation. A shop with a
  different public name sees a name difference each time. A field for the shop name costs
  one column and one input.
- **Does Sous Chef tell the person about a new difference with no question (step 3)?**
  Recommendation: yes, one message for one new difference. Default: not built until the
  owner agrees, because it is a new Slack message.
