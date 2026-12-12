# Plan 113 — The year end and the tax return that the shop files itself

Status: proposed, 12 December 2026. Nothing is built. The facts are from `origin/dev`
`c55386fe0`. The tax facts are from public pages that were open on that day. The site of
the National Tax Agency did not answer, so phase 1 reads each rule again at its source.
This plan follows Plan 110 (the Books) and needs its phases 2, 3, 4, 6 and 7.

Owner: two parts. The ledger engine (`services/ledger`) gets the year end: the fixed
assets, the year-end entries, the year close and the statements. Books (`areas/books`) gets
the rule checks, the list of dates, the returns and the files that a person hands in.

## Goal

**The objective (owner, 12 December 2026):** Pantry saves the baker as much money as
possible. The baker keeps the books, makes each filing and files, and pays for no tax
accountant and no accounting software. Each design choice in the Books is measured against
this: the fees that the shop no longer pays, the software that it no longer buys, and the
tax that the law lets it keep.

A small shop closes its year in Pantry and files its own tax returns. Pantry makes the
year-end entries, checks the books against the written rules, calculates each box of each
return, and gives the files to hand in. The person reads the result, signs and files.

Pantry does not replace a tax accountant for a hard case. It makes the plain case of a
small shop so clear that the owner can do it alone.

## Economics

- **What a shop pays today.** A retainer of ¥10,000 to ¥50,000 a month, and the year-end
  accounts with the return from about ¥100,000. That is ¥220,000 to ¥700,000 a year.
  Filing software for a company costs about ¥30,000 a year and needs a paid accounting
  plan too.
- **What the Books of Plan 110 already remove.** The bookkeeping, which is the work behind
  the retainer.
- **What this plan removes.** The year-end job and the filing software. The shop then
  pays ¥0 a year for its returns.
- **The cost.** About 37 work days for a company, and about 6 more for a sole proprietor.
  The forms change each April with the tax reform: about 3 to 5 days each year.
- **For one shop, the forms alone do not pay back:** 37 days against about ¥30,000 a year.
  They pay back as a product feature. Each paying shop saves the same amount, and "you
  need no accountant for the year end" is a reason to pay ¥9,800 a month.
- **The cost of an error.** The shop pays the tax that was missing, a penalty of about 10%
  of it, and interest (to confirm in phase 1). About 54,000 companies got a field audit in
  the last reported year. A first year with a loss has no income tax to get wrong.

## Rules

- **The shop files its own return.** Pantry is the tool. Pantry and its agents do not file
  for a shop and do not sell tax advice for one shop (税理士法 Art. 52). The agent shows a
  rule, its source and the numbers from the books. The person decides.
- **The lowest lawful tax first.** Where the law gives a choice, Pantry shows each choice
  with its yen effect from the shop's own books, and the lowest one first. No check and no
  prompt exists only to raise a shop's tax. A rule that nobody can check is not a "must"
  in the product.
- **No record that the person knows is false.** Pantry and its agents write none.
- **Each rule is a row, not a branch.** A rate, a limit, a date and a rounding rule are
  rows of one table for each tax year, each with its source: the law article or the page of
  the tax office. A change of the law is a new row with a start date.
- **Each number has a path to its entries.** A person selects a box of a return and sees
  its formula and the ledger entries behind it.
- **An idle shop costs nothing.** Each calculation runs when a person opens the page or
  when the agent asks. This plan adds no cron trigger, no alarm, no poll and no queue.
- **Scope of the forms:** a company in Japan with capital of ¥100M or less, one place of
  business, no group, no income outside Japan. A sole proprietor with a blue return
  (青色申告). Each other shop gets the accountant pack of Plan 110.

## Facts from the code

- The engine reports a trial balance and an account ledger (`services/ledger/src/reports.ts`).
  It has no profit and loss statement and no balance sheet.
- The books have a form, `company` or `sole_proprietor`, and a tax method, `standard`,
  `simplified` or `exempt` (`packages/ledger-contracts/src/records.ts`).
- A period is a month. No year close exists. The report resets income and expense at the
  start of a business year, and the owner accounts of a sole proprietor.
- Plan 110 leaves depreciation to the accountant ("Not in this plan"). No fixed asset list
  exists.
- Plan 110 gives the inputs that this plan needs, and most are not built: the day close
  (phase 2), purchases, payouts and stock (phase 3), the pack and the archive (phase 4),
  fixed entries (phase 6), bank, card and wages (phase 7).
- The Books page is a workbook on `SheetGrid`: each cell can show a formula, and a
  selection can open the entries behind it.

## Facts from outside

- A company files within two months after its year end: the corporate tax return with the
  financial statements and the account details, the consumption tax return, and the local
  returns to the prefecture and the city. In the 23 wards of Tokyo, one local return goes
  to the Tokyo tax office.
- A company with capital of ¥100M or less may file on paper. Only a larger company must
  file through e-Tax.
- The tax office publishes the e-Tax data format for software makers: the XML structure and
  the field list of each form.
- Through e-Tax, the financial statements go as CSV or XBRL and the account details as CSV
  or XML, not as PDF. The tax office gives a check page for these CSV files.
- An e-Tax return of a company needs the electronic signature of its representative.
- A sole proprietor files by 15 March. The tax office has a free return page in the
  browser.
- **Not confirmed:** if the free e-Tax program for a company runs only on Windows; the
  data format and the access rules of eLTAX (local tax); the limits that the 2026 reform
  changed. Phase 1 confirms each one.

## Design

### 1. The year end in the engine

- **Fixed assets.** A list of assets: the date in use, the cost, the class, the useful life
  and the method. The engine posts the depreciation of each month or of the year as one
  entry. An asset comes from a purchase entry: the person marks the line, or the amount
  rule suggests it.
- **The fastest lawful write-off is the default.** Under ¥100,000: an expense. Under
  ¥200,000: three equal years. Under the small-asset limit of a blue-return small company:
  an expense in the year, up to the yearly total that the law allows. Above that: the
  method with the larger early deduction that the law allows for the class. Each limit is a
  row of the rule table. The person can choose a slower method.
- **Year-end entries.** The closing stock (Plan 110), wages and social insurance that are
  earned and not paid, prepaid costs, the consumption tax of the year, and the corporate
  and local tax of the year. Each one is a draft with its calculation; the person confirms.
- **The year close.** A year closes when its twelve months are closed, no draft waits and
  the year-end checks have no open item. A closed year refuses entries, as a closed month
  does. A later change goes into the open year.
- **The statements.** The balance sheet, the profit and loss statement, the statement of
  changes in equity and the notes, for a company. The blue return statement
  (青色申告決算書) for a sole proprietor. Each line is a sum of accounts, set in the chart
  of the pack.

### 2. The rule table and the year-end checks

One table for each tax year holds each rule with its source. A check reads the books and
the table and gives a short list. Each item names the entries and the rule.

- An account that must be zero is not zero: 仮払金, 仮受金, 現金過不足.
- A purchase above an asset limit is an expense, or an asset under the limit is on the list.
- Director pay changed inside the year outside the allowed window. The item shows the part
  that is then not deductible.
- Entertainment costs against the yearly limit of a small company.
- A balance with no proof: a bank account, a card, a loan.
- A tax category that does not fit its account.
- A loss of an earlier year that the return can use.

A check that finds nothing shows nothing.

### 3. The list of dates

The choices that change tax have fixed dates. Books shows the next ones as a short list,
each with its date, its yen effect from the shop's books where a number exists, and its
source. Examples: the blue return approval, the choice of the consumption tax method for the
next year, the registration for qualified invoices, the window for a change of director
pay, the six-month payment of withheld tax, the yearly asset return to the city, and the
filing dates themselves. The list is calculated on read. It sends no message by itself.

### 4. The returns

Each return is a sheet of the Books workbook. A box is a cell with its number and its
formula. The set for a small company:

| Return                    | Forms                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consumption tax           | The return (第一表, 第二表) and its schedules, for the standard and the simplified method. An exempt shop has none                                                              |
| Corporate tax             | 別表一, 二, 四, 五(一), 五(二), 六(一), 七(一), 十五, 十六; the list of applied special measures (適用額明細書); the business outline (法人事業概況説明書); the account details |
| Local tax                 | The prefecture return (第六号様式) and the city return (第二十号様式); one return in the 23 wards of Tokyo                                                                      |
| Sole proprietor (phase 9) | 青色申告決算書, the income return and the consumption tax return                                                                                                                |

- The order is fixed: the year-end entries, the consumption tax, the corporate tax, the
  local tax. Each step uses the result of the step before.
- The exact form list comes from phase 1. A form that the shop does not need is not shown.
- A case outside the scope stops the return with one sentence that names the reason, for
  example income outside Japan. The shop then uses the accountant pack.

### 5. How the person files

Three routes, built in this order:

1. **Paper.** Pantry gives each form as a filled PDF in the layout of the tax office, and
   the statements. The person prints, signs and hands them in or sends them by post. This
   works for each small company and needs no other software.
2. **Files for e-Tax.** Pantry gives the statements and the account details as CSV in the
   format of the tax office, and the return data in the published XML format. The person
   loads them into the free program of the tax office and signs there.
3. **Direct sending from Pantry.** The person signs in the browser with their card, and
   Pantry sends the return to e-Tax and eLTAX. Phase 1 reads the sending rules and gives the
   size of this work.

After the filing, the person stores the receipt of the tax office in the books. Books keeps
a copy of each filed form as a document with its digest, and shows each tax amount with its
due date.

### 6. Agent access (FND-09)

| Tool                  | Effect   | Who             | What it does                                                    |
| --------------------- | -------- | --------------- | --------------------------------------------------------------- |
| `books_year_read`     | read     | Admin and owner | Reads the checks, the dates, the statements and a return        |
| `books_asset_propose` | proposal | Admin and owner | Stages a fixed asset or a year-end entry as a row that waits    |
| `books_year_close`    | proposal | Admin and owner | Stages the year close on a card; an admin or the owner confirms |

The agent does not file a return. A person without the right stays refused.

### 7. Text and layers

- The forms are in Japanese, as the tax office prints them. The page text around them is in
  English and Japanese.
- The engine knows the assets, the year and the statements. The returns and the rule table
  of Japan are a part of the Japan pack. Books holds the page and the tools. No other area
  imports a Books file.

## Cost of each tenant

- An idle Organisation: no cron, no alarm, no poll, no queue message and no socket from
  this plan. Its cost for 30 days is 0 rows and 0 requests.
- A year end: about 20 year-end entries, one row for the year close, and about 10 stored
  files in R2 for the filed copies. This happens one time a year.
- A PDF form is drawn in the browser. A calculation of a return reads the books and writes
  nothing.

## Phases

1. **The sources and the rule table.** Read each form, each rule and the e-Tax and eLTAX
   formats at their source. Write the rule table of the first tax year with a source for
   each row. Confirm the open facts. Give the size of direct sending. About 4 days.
2. **The year end in the engine.** Fixed assets, depreciation, the year-end entries, the
   year close and the statements. About 7 days.
3. **The checks and the list of dates.** About 4 days.
4. **The consumption tax return.** About 4 days.
5. **The corporate tax return** and its attached forms. About 9 days.
6. **The local returns.** About 4 days.
7. **Paper and the e-Tax files.** The PDF of each form and the CSV files. About 5 days.
8. **Direct sending.** The size comes from phase 1.
9. **The sole proprietor.** 青色申告決算書, the income return and the consumption tax
   return, with the values to enter on the free page of the tax office. About 6 days.
10. **Pay** (decision D5). Pay, the pay slip, the year-end adjustment and the yearly
    reports. About 12 days.

A company files its first return two months after its first year end. Phases 1 to 7 must
be on production one month before that date for the first shop that uses them.

## Proof

Each journey is in `workers/platform/tests/e2e/` and writes its artifact to
`output/plan-113/`. The expected numbers of a return come from a worked example of the tax
office or from a case that a person calculated by hand from the law, with the source in the
fixture. A fake outside service only records calls and answers them.

1. A company in its first year with a loss: a year of books, the assets of the shop
   fit-out, the year-end entries, the close, the statements and each return. The loss
   moves to the next year.
2. The next year with a profit: the loss of year one lowers the income, the reduced rate
   applies to its part, entertainment costs pass the limit, and director pay changed one
   time outside the window.
3. Consumption tax: the standard method with sales at 8% and 10%, purchases with and with
   no qualified invoice and a small-amount purchase; the simplified method with two kinds
   of business; an exempt shop gets no return.
4. Fixed assets: one asset for each write-off rule and the yearly limit of the small-asset
   rule; a slower method that the person chose stays.
5. The list of dates shows a choice with its yen effect before its date and not after it.
6. The files: each PDF has each box of the return, and each CSV has the records of the
   published format. Before a release, a person runs the CSV files through the check page
   of the tax office one time.
7. The agent reads the checks and stages the year close; an operator is refused.
8. A random-command journey of the engine: about 10,000 posts, corrections, repeats with
   the same key, month closes and year closes. After each command, each entry balances,
   a closed period has no change, a reversal is the exact opposite, and a repeat writes
   nothing.
9. `idle-tenant-cost.test.ts` stays at zero for this plan.

## Decisions for the owner

### D1 — Which filer first

- **Recommendation:** the company first, then the sole proprietor. Kiji's own shop is a
  company. A new shop often has a loss in its first year, where an error costs almost
  nothing.
- **Cost:** the company needs about 37 days; the sole proprietor about 6 more. Most small
  cafés are sole proprietors, so the second route opens the larger group of shops.
- **Default:** the company first.

### D2 — How the first return is handed in

- **Recommendation:** on paper. It works with a Mac, it needs no card reader and no other
  program, and a small company may file on paper.
- **Cost:** the person prints about 30 pages one time a year and brings or posts them.
  Direct sending removes this, but its size is not known before phase 1.
- **Default:** paper first, then the e-Tax files, then direct sending.

### D3 — A tax accountant in the first year

- **Recommendation:** none, when the first year has a loss. The return then has no income
  tax to get wrong, and a wrong loss amount is corrected in the next return.
- **Cost:** a one-time review of the first return costs about ¥100,000. With no review, the
  owner reads each form against its source one time.
- **Default:** no accountant.

### D4 — Tax credits for a small company

- **Recommendation:** after the first return. A credit, for example for a wage rise, can
  save real money, but each one adds forms and facts that Pantry does not have.
- **Cost:** about 2 to 3 days for each credit, and its yearly changes.
- **Default:** none in this plan. The list of dates names a credit that the shop may be
  able to use, with its source.

### D5 — Pay and the year-end adjustment of pay

- **Recommendation:** build it, as phase 10. The objective is no accountant and no
  accounting software. A shop with one employee must calculate pay, withhold tax and
  insurance, adjust the tax at the year end and send the yearly reports. With no pay in
  Pantry, the shop buys pay software or pays an office for it.
- **Cost:** about 12 days: pay from the withholding table and the insurance rates (rows of
  the rule table), the pay slip, the year-end adjustment, and the yearly reports to the tax
  office and the city. About 2 days each year for the new rates. This reverses the rule of
  Plan 110 that Pantry calculates no pay.
- **Default:** phase 10, after the first company return. Until then the list of dates names
  each due date.

### D6 — The exports of Plan 110 for accounting software

- **Decided (owner, 12 December 2026):** they stop until a paying shop asks. Phase 4 of
  Plan 110 planned the journal in the formats of freee, Money Forward and Yayoi, and phases
  8 to 10 planned connections to freee, Money Forward and Xero. Each one serves software
  that the shop no longer needs.
- **Stays:** the archive download of phase 4, because the retention rule and the delete rule
  need it, and one plain journal CSV for a shop that still has an accountant. The reference
  of the three import formats also stays, for the day that a shop asks.
- **Saved:** about 5 days for the three writers and about 15 days for the connectors.

## Not in this plan

| Item                                                     | Why                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Pay, the year-end adjustment of pay and the wage reports | Decision D5: phase 10 by default. Until then the list of dates names them    |
| A shop outside the scope                                 | A larger company, a group, more than one place, income outside Japan         |
| Help in a tax audit                                      | A tax accountant does this, when it happens                                  |
| A country other than Japan                               | Each country is a pack of its own, after a paying shop asks                  |
| A formal proof of the code                               | It checks code against our table, not our table against the law. See proof 8 |
