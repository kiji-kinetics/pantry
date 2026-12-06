# Plan 105 — The Google Maps agent

Status: phases 0 and 1 are live in production since 4 December 2026, proven against
a fake of the Google APIs. No call went to Google: Google has not approved the API
access of Kiji. Phases 2 to 4 are proposals.

This plan depends on Plan 102 (Hours and roster) and extends it. Plan 102 owns the
hours of the shop (`shop_hours`, `shop_special_day`) and the write of the hours to
Google. This plan adds no second hours model.

## Goal

A customer finds a café on Google Maps first. A wrong name, wrong hours or a missing
order link there costs the shop a visit. The shop owner has no time to check the
profile.

Kiji Pantry keeps the Google Business Profile of the shop correct:

- It shows what Google Maps says beside what Pantry has.
- It tells the person each difference, in the Portal and through Sous Chef.
- Later it corrects the profile, after the person approves the exact change.

## Facts from the code (origin/dev `38920b516`)

- Pantry has no shop hours record yet. The serving hours of the café menu are the
  nearest fact: `validity.schedule` of the published menu in the commerce engine,
  which the Menus page shows as `MenuHours`.
- The shop name is the Organisation name.
- The QR order page has one address for a shop. Two café routes built it, each with
  its own copy of the function.
- Google sign-in code exists for Gmail and Calendar: the PKCE helpers, the state
  format `<organisationId>.<random>`, the Vault for the tokens, and the revoke call.
- A first-class Integrations provider needs about 35 to 40 files and a rebuild of four
  checked tables on each deployed regional database.

## Facts about Google (not verified)

I wrote these facts from memory. I did not read the pages of Google. Verify each one
on the Google pages before the first real sign-in.

- The scope is `https://www.googleapis.com/auth/business.manage`. It lets an app read
  and change the profile. Google has no scope that only reads.
- Three APIs hold what phase 1 reads, and the Google Cloud project must enable each:
  - Account Management: `GET mybusinessaccountmanagement.googleapis.com/v1/accounts`.
  - Business Information:
    `GET mybusinessbusinessinformation.googleapis.com/v1/{account}/locations` with a
    `readMask` (`name`, `title`, `websiteUri`, `regularHours`, `specialHours`,
    `metadata`, `storefrontAddress`).
  - Place Actions: `GET mybusinessplaceactions.googleapis.com/v1/{location}/placeActionLinks`
    for the order links.
- Google gives these APIs to a project only after an application. Before the
  approval, the quota of the project is zero, and each call answers 403 or 429.
- The profile must be claimed and verified by the shop owner.
- Google and the public can change a profile. So Pantry reads it again.

## What phases 0 and 1 do

The Menus page has a third sheet, **Google Maps** (`/menus?tab=google-maps`).

### Phase 0: the profile by hand

No Google access is necessary. The sheet shows **Values for the profile**:

1. Claim and verify the shop on Google Business Profile (a link opens it).
2. Set the name of the shop. The sheet shows the name, with a copy button.
3. Set the hours. The sheet shows the opening hours of each weekday, from the shop
   hours of Plan 102.
4. Set the special days, such as a holiday. The sheet shows each special day from
   today on, with a copy button. This step shows only when the shop has one.
5. Add the order page as the website or as the order link, with a copy button.

One line shows the state: not connected, waiting for Google, sign in again, choose a
location, or connected.

### Phase 1: sign in, read, compare

- An admin or the owner chooses **Sign in with Google**. Google asks for the consent.
  The person returns to the sheet.
- If the Google account has more than one location, the person chooses one.
- The sheet shows **Differences**: the name, the hours of each weekday, each special
  day from today on, and the order page link. Each difference shows the value of
  Pantry and the value of Google. A special day of Google before today does not
  count. "The profile matches Pantry" shows when there is none.
- The sheet also lists the special days of the profile.
- If Google refuses the project (403 or 429), the state is **Waiting for Google**,
  and the values by hand stay on the sheet.
- If Google refuses the sign-in later, the state is **Sign in again**. Pantry makes
  no further call until the person signs in.
- If Google does not answer, the sheet shows the saved profile and says so.
- **Disconnect** removes the grant of Kiji at Google and the saved profile. It
  changes nothing on the profile.

Phases 0 and 1 send no write to the profile. The Google requests are the reads above
and the OAuth token and revoke calls.

### Sous Chef

`google_profile_read` is a read tool of the Integrations family. It returns the same
state and the same differences as the sheet, through the same domain function and
the same one-hour limit. A turn offers it when the person has
`commerce.entity_plane.context`, the capability of the Menus reads. The profile text
is written outside the Organisation, so the tool labels it as outside-written content
(Plan 89). A viewer gets no answer from it.

## Design

### Records

One table in the regional database, `google_profile_link`, with one row for an
Organisation. The patch script is
`workers/platform/scripts/plan-105-google-profile-d1-patch.sql`.

| Field group        | Fields                                                        |
| ------------------ | ------------------------------------------------------------- |
| Sign-in in process | hash of the state, PKCE verifier, expiry, person, return path |
| Connection         | Vault handle of the tokens, account, location, state, person  |
| Saved profile      | the profile as JSON and the time of the last read             |

- The tokens are in the Vault. The row holds only the handle.
- The purge catalogue erases the row with the Organisation.
- The states are `not_connected`, `waiting_for_google`, `reconnect`,
  `choose_location` and `connected`. `not_configured` is not stored: it means that
  the Worker has no OAuth client for the profile.

### Modules

| Module                                                                   | Work                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------- |
| `areas/integrations/server/provider-adapters/google-business-profile.ts` | The Google protocol, with an injected `fetch`           |
| `areas/integrations/server/google-profile/store.ts`                      | The only queries on the table                           |
| `areas/integrations/server/google-profile/compare.ts`                    | One week of hours for each side, the differences        |
| `areas/integrations/server/google-profile/page.ts`                       | The domain functions: read, sign in, choose, disconnect |
| `areas/integrations/server/control/routes/google-profile.ts`             | The routes                                              |
| `areas/cafe/contract/server/shop-facts.ts`                               | The order page address                                  |
| `packages/control-api/src/google-profile.ts`                             | The shapes that the Portal and the Worker share         |
| `areas/cafe/ui/features/content-studio/google-profile-panel.tsx`         | The sheet, in English and Japanese                      |

Plan 102 phase 3 reuses the adapter and adds `locations.patch` to it. Since
6 December 2026 the comparison reads Pantry's hours from `shop_hours` and
`shop_special_day` (Plan 102), and it compares the special days. A shop that saved no
hours compares no hours. The read of the page no longer reads the stock snapshot of
the commerce engine: the shop name gives the order page address.

### Routes

| Route                                                        | Who                    |
| ------------------------------------------------------------ | ---------------------- |
| `GET /v1/control/organisations/:id/google-profile`           | operator or higher     |
| `POST /v1/control/organisations/:id/google-profile/start`    | admin or owner         |
| `POST /v1/control/organisations/:id/google-profile/location` | admin or owner         |
| `DELETE /v1/control/organisations/:id/google-profile`        | admin or owner         |
| `GET /v1/control/providers/google_business_profile/callback` | Google, with the state |

The state of a sign-in works one time and for a short time. The callback sends the
person to the Portal path that started the sign-in. A path outside `/portal` becomes
`/portal`.

### The comparison

- Name: equal when the two names match without case, character width and extra
  spaces.
- Hours: each side becomes one week of opening periods. A Google period that ends on
  the next day becomes two periods. Each weekday compares alone.
- Order link: equal when the website of the profile or one of its order links is the
  address of the QR order page, without a final slash.

## Cost for one Organisation for 30 days

| Case                                    | Google reads | D1 rows written | Cost          |
| --------------------------------------- | ------------ | --------------- | ------------- |
| Nobody opens the sheet                  | 0            | 0               | $0            |
| Not connected, sheet open               | 0            | 0               | $0            |
| Connected, sheet open all day, each day | at most 720  | at most 720     | about $0.0007 |

- No cron, no alarm, no poll and no queue.
- Pantry reads Google when a person opens the sheet or when Sous Chef runs the tool,
  and at most one time in an hour.
- A read that finds the same profile moves only the read time of the row. That one
  row write is what holds the one-hour limit. The new access token is not saved.
- A read that Google does not answer writes nothing.
- The idle tenant journey needs no new budget line: this plan adds no cron trigger,
  no alarm and no Durable Object constructor.

## Phases

0. **The profile by hand.** Built. The values, the checklist and the state line.
1. **Sign in, read, compare.** Built against a fake. Sous Chef reads the differences.
2. **Correct the profile.** Proposed. It comes with Plan 102 phase 3: the hours and
   the special days go to Google from `shop_hours`. This plan adds the order link and
   **Send to Google** for one difference. Each write is an effect outside Pantry: a
   person approves it with the button, and an agent asks the person who asked, with
   the exact change. It adds one capability in
   `foundation/authority/authorization/capability-catalogue.ts`; apply
   `node scripts/capability-policy-backfill-sql.mjs` before that release.
3. **Tell the person.** Proposed. When a read finds a new difference, Sous Chef
   says so one time in Slack. It still reads only when a person or a turn asks.
4. **Reviews.** Proposed. Sous Chef reads new reviews and drafts an answer. A person
   approves each answer. A review is outside-written content.

Each phase is useful alone.

## Proof

One journey, `workers/platform/tests/e2e/google-profile.test.ts`:

```bash
pnpm --filter @kiji-kinetics/platform test:e2e tests/e2e/google-profile.test.ts
```

The fake of Google only records each request and answers it. The product code makes
each outcome that the journey asserts:

- With no OAuth client, the sheet gives the values by hand.
- A viewer cannot read the sheet. A staff member cannot start the sign-in.
- A refused consent with a hostile return path sends the person to `/portal` with
  the failure code.
- The sign-in sends the PKCE proof, and its state works one time.
- A 403 from Google gives **Waiting for Google**, and a second open within the hour
  makes no Google call.
- Two locations: the person must choose, and an unknown location is refused.
- The differences are Saturday, Sunday and the order link.
- Sous Chef gives the same differences with `google_profile_read` and makes no
  Google call. A viewer gets no answer in the chat.
- After the owner corrects the profile and an hour passes, no difference stays, with
  exactly four Google requests.
- A refused token refresh gives **Sign in again**, with no further call.
- A staff member cannot disconnect. An admin can, and Google gets the revoke call.
- Each recorded Google request is a `GET` of the three APIs or an OAuth token or
  revoke call.

The journey writes `output/plan-105/google-profile.json`: the values by hand, the
differences, the answer of the agent and each Google request in order.

The fake does not prove that Google answers like it. One real sign-in with a real
location is the proof for that, before a release.

## What a real profile still needs

1. **The API access application.** Only the owner of Kiji can send it: the "Business
   Profile APIs" access request for the Google Cloud project of Kiji. Plan 102 D7
   names the same application. One application serves both plans.
2. **The three APIs enabled** in that project: Account Management, Business
   Information and Place Actions.
3. **The OAuth consent screen with `business.manage`.** Google can ask for a
   verification of the app for this scope. Its conditions and its time are not
   checked.
4. **An OAuth client** with the redirect address
   `<public origin>/v1/control/providers/google_business_profile/callback`. Its id
   and secret go into the Wrangler secrets `GOOGLE_PROFILE_OAUTH_CLIENT_ID` and
   `GOOGLE_PROFILE_OAUTH_CLIENT_SECRET`.
5. **The D1 patch** on each regional database, before the release.
6. **A real, verified location.** The café opens in 2027. Until then a test
   profile is necessary, or the profile of a shop that agrees.
7. **The quota.** The default after the approval is not checked. One shop uses at
   most 3 requests an hour (accounts, locations, order links).

## Decisions for the owner

- **D1. Do phases 0 and 1 write to Google?** Decided: no. They read only. The request
  for a Google Maps agent includes changes to the profile; those come in phase 2,
  with the approval of the person. Default: phase 2 starts after Plan 102 phase 1 and
  after Google approves the project.
- **D2. Which hours does phase 1 compare?** Decided: the serving hours of the café
  menu, until Plan 102 lands. Then the comparison reads `shop_hours`. Done on
  6 December 2026, with the special days.
- **D3. Own record or a full Integrations provider?** Recommendation and default: the
  own record, `google_profile_link`. It costs one table and 11 new source files. A
  full provider costs about 35 to 40 files and a rebuild of four checked tables on
  each deployed database. If Plan 102 phase 3 needs the provider outbox, the move is
  then one task.
- **D4. Where does the person connect and read?** Recommendation and default: the
  **Google Maps** sheet of the Menus page. Plan 102 names the Integrations page for
  the connection. The sheet moves to the Hours & roster page when Plan 102 builds
  it: one import changes. The other choice is a card on the Integrations page now; it
  costs a second place for one small flow.
- **D5. Who reads and who connects?** Recommendation and default: an operator or
  higher reads. An admin or the owner signs in, chooses the location and
  disconnects. A viewer reads nothing.
- **D6. A new capability for the read tool?** Recommendation and default: no. The
  tool uses `commerce.entity_plane.context`, so no policy backfill is necessary for
  phase 1. Phase 2 adds a capability for the writes.
- **D7. Which name does Pantry compare?** Recommendation and default: the
  Organisation name. A shop with a different public name gets a name difference each
  time; a shop name field costs one column and one input, and it can come with
  Plan 102.
- **D8. How often does Pantry read Google?** Recommendation and default: at most one
  time in an hour for a shop, and only when a person or a turn asks. A shorter limit
  costs more Google quota and gives nothing for a profile that changes a few times in
  a year.
- **D9. Does Sous Chef tell the person about a new difference with no question?**
  Recommendation: yes, one message for one new difference (phase 3). Default: not
  built until the owner agrees, because it is a new Slack message.
