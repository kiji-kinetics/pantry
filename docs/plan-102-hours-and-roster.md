# Plan 102 — Hours and roster

Status: phase 1 (shop hours) is live in production since 5 December 2026, with the
page changes of that day (the week as time lines, the open-now line, links from the
special days, copy to other days, a closed period). Phase 2 (the roster) is built on
6 December 2026, and it is live since 6 December 2026 00:44 UTC (Platform `dcff1e81`,
with its regional D1 patch). Phase 3 waits for the access of Google (D7).
The file paths of the design are those of the plan's start, `origin/dev`
`794db858e`; the phase paragraphs give the built paths. The first version of this
plan was a "staff hours" view: the people that each half hour needs. The owner
rejected its mock on the same day,
because it did not show the two things that matter. That view is now phase 4.
The owner accepted the mock of the page below on the same day: a Week view and a Day
view.

Owner: Café, for the shop hours and the roster, with the Integrations area for
Google Maps.

## Goal

One page, **Hours & roster**, answers two questions for a week:

1. When is the shop open? This includes each special day, such as a holiday.
2. Who works, and at which hours?

A change of the shop hours also goes to Google Maps, so that the hours there are
always correct, in a holiday season too.

Not in this plan:

- A time clock and payroll. They stay integrations.
- Shift swaps, leave requests and availability.
- A forecast of demand.

## Facts from the code

- Pantry has no staff record. A member has an access role (`owner`, `admin`,
  `operator`, `viewer`). No record holds a shift, hours or a wage.
- The opening hours exist one time: `opens_at_minute` and `closes_at_minute` of
  `device_alert_setting`, one pair for all days, with the `time_zone`. Only the device
  alerts read them. No record holds a closed day or a special day.
- One Organisation is one shop: `device_alert_setting` has the Organisation as its key.
- The QR order page and the Register do not read the opening hours.
- Pantry has no code for Google Maps. It has Google sign-ins for Gmail, Google Drive
  and the Google Sheet of Costs (`areas/integrations/server/provider-adapters/`,
  `foundation/connections/mail/gmail-authorization.ts`).
- Labor is one typed figure: `daily_labor_minor` of `bakery_cost_plan`.
- `GET …/commerce/sales-timeline` gives the orders of each half hour for a window of at
  most 32 days. Phase 4 uses it.

## Facts about Google Maps

The hours on Google Maps come from the Google Business Profile of the shop.

- The Business Profile API has `locations.patch` with the fields `regularHours` and
  `specialHours`. Special hours are for one date and override the regular hours.
- The owner of the profile signs in with Google and gives the scope `business.manage`.
- Google must approve the Google Cloud project of Kiji before the API answers. The
  owner of Kiji sends the application. Its conditions and its time are not checked
  yet: read them on the application form before phase 3 starts.
- The profile must be verified. Google can review an edit before it shows it.
- Google and the public can change the hours of a profile. So Pantry must read the
  profile again, and show a difference.

## The page

The page shows one week, in two views with one switch. The owner chose this on
4 December 2026, from a mock:

- **Week.** A table: one row for the shop hours and one row for each person, and one
  column for each day. A cell shows a time range. A day name opens the Day view.
- **Day.** A time line for one date: one bar for the shop hours and one bar for the
  shift of each person, on one time axis. It shows an overlap and a gap.

Both views have the same parts:

- The shop hours of each day, with **Closed** and a label for a special day.
- A change of the hours applies to one date ("Only 24 December") or to each week
  ("Each Thursday"). A change for one date is a special day.
- A shift has a person, a date, a start and an end. An empty cell adds a shift.
- A note for each time when the shop is open and nobody works.
- The state of Google Maps, and the list of the special days to come.
- One button: **Save**, or **Save and update Google Maps** when the hours changed.
- The hours of each person for the week.

The page is flat: one list and no second pane. The build uses the components of
`foundation/ui`, with a `Popover` for the edit of a cell. The text is in English and
in Japanese (Plan 101).

## Design

### Records

Regional D1, with one patch script for each phase in `workers/platform/scripts/`:
`plan-102-shop-hours-d1-patch.sql` and `plan-102-roster-d1-patch.sql`.

| Record             | Fields                                                               | Owner |
| ------------------ | -------------------------------------------------------------------- | ----- |
| `shop_hours`       | Organisation, weekday, `opens_at_minute`, `closes_at_minute`, closed | Café  |
| `shop_special_day` | Organisation, date, the same hours, closed, reason                   | Café  |
| `staff_person`     | Organisation, name, role, optional member, archived; no wage (D6)    | Café  |
| `staff_shift`      | Person, date, `starts_at_minute`, `ends_at_minute`                   | Café  |

- `device_alert_setting` loses its two hour columns in the same patch. The device
  alerts read `shop_hours` and `shop_special_day`. The time zone stays one value for
  the Organisation.
- One function gives the hours of a date: the special day, or else the weekday. The
  page, the device alerts, the QR order page and the agent call it.
- A `staff_person` is not a member. Most staff have no Portal account. An optional
  link names the member, for a later "my shifts" view.
- A shift repeats by copy: **Copy last week** fills an empty week. No rule engine.

### Where the hours go

| Reader             | What changes                                                        | Phase |
| ------------------ | ------------------------------------------------------------------- | ----- |
| Device alerts      | They use the hours of the date, with closed days and special days   | 1     |
| QR order page      | It shows the hours, and it says "Closed" outside them (decision D4) | 1     |
| Google Maps        | `regularHours` and `specialHours` of the profile                    | 3     |
| Sous Chef in Slack | "Are we open on 3 January?" and "Who works on Saturday?"            | 1, 2  |

### Google Maps

- A new provider adapter, `google-business-profile`, in
  `areas/integrations/server/provider-adapters/`. It uses the Google sign-in code that
  exists, with the scope `business.manage`. The owner connects it on the Integrations
  page and chooses the location.
- A save of the hours writes the records and one outbox entry. A queue consumer sends
  one `locations.patch`. The receipt holds the sent hours and the answer of Google.
- The page shows three states: up to date, not updated yet, and failed with the
  reason. A failed update keeps the saved hours and offers **Try again**.
- The update is an effect outside Pantry. A person who saves the hours approves it
  with the button. An agent that changes the hours asks the person who asked, with
  the exact hours (Plan 89 and Plan 81).
- Pantry reads the profile when a person opens the page, and at most one time in an
  hour. If Google shows other hours, the page says so and offers **Send our hours**.
  No cron and no poll.
- Until Google approves the project, the page shows the hours and a link to the
  Business Profile, so that the owner can copy them by hand.

### Agents

Each action of the page is also an action of the Portal chat agent.

| Tool                 | Does                                          | Capability                        |
| -------------------- | --------------------------------------------- | --------------------------------- |
| `shop_hours_read`    | The hours of a date range, with special days  | `organisation.shop_hours.read`    |
| `shop_hours_propose` | Proposes a weekday or a special day on a card | `organisation.shop_hours.propose` |
| `roster_read`        | The shifts of a week, and each gap            | `cafe.roster.read`                |
| `roster_shift_set`   | Adds, changes or removes one shift            | `cafe.roster.save`                |
| `roster_view_open`   | Not built (see phase 2)                       | None                              |

The capabilities go into `capability-catalogue.ts`, with the policy backfill before
the release. Phase 1 adds the two of the shop hours, and phase 2 the two of the
roster. An operator or higher saves. A viewer reads the shop hours.

### Personal data

The roster holds the names and the hours of employees, and later a wage. This is new
for Pantry.

- A viewer does not read the roster or a wage (decision D5).
- The roster of a person follows the information flow rules: a title, a preview or a
  Slack answer does not show it to a person without `cafe.roster.read`.
- A wage is optional. Phase 2 stores none.
- Google gets the shop hours only. It gets no name and no shift.

## Cost for one shop for 30 days

| Item                                           | Per 30 days                        | Cost |
| ---------------------------------------------- | ---------------------------------- | ---- |
| A shop that changes nothing                    | Nothing reads or writes            | $0   |
| A roster for each week                         | About 60 shift rows in 4 saves     | ~$0  |
| A change of the hours, two times               | 2 saves, 2 queue messages, 2 calls | ~$0  |
| The page opens two times a day, with Google on | At most 60 reads of the profile    | ~$0  |

The plan adds no cron, no alarm and no poll. `idle-tenant-cost.test.ts` must pass with
its present budget.

## Phases

1. **Shop hours.** The two hours records, the page with the hours row, the special
   days, the device alerts and the QR order page on the same function, and the two
   hours tools. The application to Google starts in this phase, because the approval
   takes time. Built on the branch `plan-102` (4 December 2026): the
   page is **Shop hours** (`shop-hours`) in the Pantry sidebar, beside Register; phase 2
   names it **Hours & roster**. The routes are `GET` and `PUT
/v1/control/organisations/:id/shop-hours` (a viewer reads, an operator saves). The
   change of one day is `ShopHoursChange` in `@kiji-kinetics/control-api`; the page and
   the agent's card make the same change. The agent proposes on a card
   (`shop_hours_propose`, a configuration draft of the family `shop_hours`), because a
   change reaches the public order page; the person who asked confirms it. With order
   ahead (Plan 104), the order page takes an order while the shop is closed for a
   pickup time when it is open, and it offers no pickup time on a closed day. Since
   6 December 2026 the Google Maps sheet of Plan 105 compares the profile with these
   shop hours and their special days, and it gives the special days to copy by hand
   until phase 3.
2. **Roster.** The staff list, the shifts, the gap notes, **Copy last week** and the
   roster tools. Built on the branch `plan-102` (6 December 2026), not released. The
   records are `staff_person` and `staff_shift`, with no wage (D6). The routes are
   `GET /v1/control/organisations/:id/roster?week=<date>` and `PUT …/roster`, for an
   operator or higher (D5). A viewer gets `organisation_role_insufficient`, and the
   page shows the shop hours with no staff rows and no error. The page is now
   **Hours & roster** (営業時間とシフト); its segment stays `shop-hours`. A line of the
   week marks each gap and counts the people of the day, and the week shows "The
   roster has N h this week." and **Copy last week**. The day shows one lane for each
   person, a shift editor with steps of 30 minutes and **Remove shift**, and a line
   for each gap. The Staff card adds, renames and archives a person. One **Save**
   saves the roster and the hours. One pure function, `rosterWeekGaps` in
   `@kiji-kinetics/control-api` (`staff-roster.ts`), finds the gaps for the page, the
   route and the agent: a time when the shop is open and nobody works, on the hours of
   the date (a special day too). With no saved hours, it finds no gap. The demo shop
   has Aiko, Ren, Mei and Sota, and one gap on Friday from 15:00 to 16:00. Decisions
   of the build:
   - A save sends each change with its `before` and its `after`. If the stored row is
     not `before`, the server refuses the whole save (`staff_roster_changed`, 409)
     and writes nothing. A change that is stored already writes nothing, so the same
     save two times changes nothing. A version number for the week would refuse a
     change of one shift because of a change of another shift, so the plan does not
     use one.
   - **Save** sends the roster first and the hours second. If the roster is refused,
     the page saves no hours and says that the roster changed.
   - `roster_shift_set` is a step of a staff page: it checks the role of the person
     at the call and writes a receipt, with no card. A shift stays inside the
     Organisation and reaches no customer. The hours tool asks on a card, because the
     hours reach the public order page.
   - `roster_view_open` is not built. `portal_open_page` opens the page already. A
     week on the page needs a page command (Plan 87), and the agent gives the week
     with `roster_read`.
   - The agent does not add, rename or archive a person. A person is personal data,
     and the Staff card does it in a few clicks.
   - An archived person keeps the past shifts and loses the shifts from today on.
     The page lists the people in the order in which they were added, at most 100.
   - The shop hours module moved from `foundation/tenancy` to the Café area. The
     device alerts and the configuration drafts reach it through the port
     `shopHours` (`areas/cafe/contract/server/shop-hours.ts`).
3. **Google Maps.** The adapter, the update on a save, the receipt and the check for a
   difference. It needs the approval of Google.
4. **People needed and labor cost.** The old view of this plan, as a help for the
   roster: the page marks a half hour that has fewer people than the work needs, and
   Costs & margins can take its labor from the roster hours and the wages. The section
   below keeps the rules.
5. **Later.** The week goes to each person in Slack or LINE, and a person asks for a
   swap. A time clock and a payroll export stay integrations.

Each phase is useful alone.

## Proof

E2E journeys, one for each phase:

- **Hours.** An operator closes one date and saves. The device alerts stay silent on
  that date, and the QR order page says "Closed". A viewer cannot save.
- **Roster.** An operator adds shifts for two people. The page read names the one time
  when the shop is open and nobody works. A longer shift removes the note. A viewer
  gets a refusal for the roster.
- **Google Maps.** A save of a special day gives one call to the fake Google with the
  correct `specialHours`, and one receipt. A second save with no change gives no
  call. A refusal from Google gives the failed state and keeps the hours.
- **Agent.** In a chat, the agent changes the hours of a date. The person gets the
  card with the exact hours, and the call to Google follows the approval.

One simple journey on the real Google profile of the owner's shop runs before the
release of phase 3. The artifact of each journey is the week as JSON. A browser
journey gives the pictures of the page in light and dark.

## Phase 4: people needed

The first version of this plan defined one pure function, `calculateStaffHours`, in
`@kiji-kinetics/kitchen-control-api`. It stays the design of phase 4.

It gives the work minutes and the people needed for each half hour of a date:

1. **Production work.** The batches of a day times the hands-on minutes of a batch,
   spread evenly from the start of work to the opening.
2. **Counter work.** The orders of a half hour times the counter minutes of an order,
   plus the hands-on minutes of each prepared drink.
3. **Open and close.** The minutes to open join the production work. The minutes to
   close go after the closing.
4. **People.** Before the opening and after the closing: the work minutes divided by
   30, rounded up. While the shop is open: the work minutes divided by 30 and by a
   counter share of 85%, rounded up, and not below the fewest people.
5. **Too few orders.** With less than two weeks of orders, the planned units spread
   evenly over the opening hours, and the page says so.

The inputs are the planned units and the batches of the cost model, the orders of the
sales timeline, the shop hours of this plan, and typed numbers for the hands-on
minutes of each product. With the roster, the labor of a day is the hours of each
shift times the wage of its person. No estimate of paid hours is then necessary.

An example with assumed inputs: 60 orders a day, 3 batches of 30 minutes and 10
opening hours give 4.5 hours of work in 12.5 hours of presence. So the minimum
presence sets the labor of a small shop, and the roster is the correct first view.

## What a full shift manager adds

| Step               | What it adds                                    | New duty                              |
| ------------------ | ----------------------------------------------- | ------------------------------------- |
| This plan          | Shop hours, staff list, shifts, gaps            | Personal data of employees            |
| Publish and change | The week in Slack or LINE; a swap request       | Messages to people outside the Portal |
| Time clock         | Real start and end, at the Register or a device | A legal record of hours               |
| Payroll            | Pay from the hours                              | None, if it stays an export           |

Labor rules are the cost of the later steps. In Japan, a shift of more than 6 hours
needs a break of 45 minutes, and one of more than 8 hours needs 60 minutes. Overtime
and work from 22:00 to 05:00 each add at least 25% to the wage. The recommendation is
to stop before the time clock and to integrate one.

## Decisions for the owner

- **D1. Which design of the page?** Decided on 4 December 2026: the table for the
  Week view and the time line for the Day view, on one page. Changed by the owner on
  5 December 2026, on the built shop hours: the week is a time line too, one line for
  each day, so the hours of the whole week show at a glance. The Week and Day switch is
  gone: a day opens from its line, and a back button returns to the week. The roster of
  phase 2 must fit this: the lines of a week show the shop hours, and the day shows
  the shift of each person.
- **D2. Where does the page live?** Recommendation and default: one page,
  **Hours & roster**, in the Café area, beside Menus, Order queue and Register. The
  other choice is two pages: the hours in the Organisation settings and the roster in
  Café. It costs one more page and separates two things that the owner reads together.
- **D3. Does a save update Google Maps with no second question?** Recommendation and
  default: yes, for a person. The button says so. An agent always asks the person
  first.
- **D4. Does the QR order page refuse orders outside the shop hours?** Recommendation
  and default: it shows "Closed" and the next opening time, and it takes no order. It
  costs one read of the hours on the page load, which the menu read can carry.
- **D5. Who reads the roster?** Recommendation and default: an operator or higher. A
  viewer reads the shop hours only.
- **D6. Does phase 2 store a wage?** Recommendation and default: no. A wage comes with
  phase 4, when Costs & margins uses it.
- **D7. Who sends the application to Google?** Only the owner of Kiji can. The form is
  the "Business Profile APIs" access request of the Google Cloud project of Kiji.
  Default: I prepare the answers when phase 1 starts, and the owner sends them. The
  answers are in "Google API access" below (6 December 2026).

## Google API access

Read on 6 December 2026 from Google's pages
(`developers.google.com/my-business/content/prereqs` and `.../basic-setup`). The form
itself did not load for an automated read, so its exact fields are not checked.

Google's conditions:

- The applicant manages a Google Business Profile that is verified and active for
  60 days or more. It can be the applicant's own shop or office, or a profile of a
  client that the applicant manages.
- A website that represents the business is listed on that profile.
- The email of the application is an owner or a manager of that profile.

So the application can go only when such a profile exists. If the first Kiji café has
no verified profile yet, verify one as soon as the shop has an address, and apply 60
days later. A profile of the office of Kiji Kinetics also qualifies, if it is
verified and has `kiji.sh` as its website.

Steps for the owner:

1. In Google Cloud, open the project of the Kiji sign-in (the one that holds
   `GOOGLE_PROFILE_OAUTH_CLIENT_ID`). Copy its **Project Number** from the Dashboard.
2. Open `support.google.com/business/contact/api_default` with the Google account
   that owns the profile. Choose **Application for Basic API Access**.
3. Give the project number, the profile, the website `https://kiji.sh`, and the use
   case below.
4. Google sends an email after the review. The quota of the Business Profile APIs in
   the project shows the result: 0 QPM is not approved; 300 QPM is approved.
5. After the approval, enable the APIs: My Business Account Management, My Business
   Business Information, My Business Place Actions, and Google My Business. The OAuth
   scope is `https://www.googleapis.com/auth/business.manage`.

The use case, to paste:

> Kiji Pantry is the operating system of a bakery café. The owner of a shop signs in
> with Google and links the Business Profile of their own shop. Pantry reads the
> name, the regular hours, the special hours, the website and the order links of
> that one location, at most one time in an hour, and shows the owner each
> difference from the hours that the shop keeps in Pantry. When the owner saves new
> opening hours or a holiday in Pantry, Pantry updates the regular hours and the
> special hours of that location with `locations.patch`. A change that the assistant
> of Pantry proposes waits for the owner's approval. Pantry does not post, answer
> reviews, or manage any other location.
