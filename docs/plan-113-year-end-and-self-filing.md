# Plan 113 — The year end and the tax return that the shop files itself

Status: in work. Proposed on 12 December 2026. Phase 1 is on `dev` (13 December 2026).
Phases 2 to 7 and 9 are on `dev` (14 December 2026, `df470f8a9`), with the fixes of the
review of 14 December 2026. They are in production (checked on 22 December 2026: the
release of `dev` `21e336b50`, 21 December 2026, 06:30 UTC, holds them, and the live Portal
shows the year end pages); "Proof"
gives the state of each proof; see "Phases" for what each one holds and what is left. Phase 8 waits for a test
request to the tax office, and phase 10 for decision D5. The facts
of the code are from `origin/dev` `c55386fe0`. Each tax fact was read at its source on 13
December 2026: the law at e-Gov, the National Tax Agency, e-Tax, the local tax body (eLTAX)
and the Tokyo tax office. A fact that was not read says so.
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
- **The cost.** About 40 work days for a company, and about 6 more for a sole proprietor.
  The forms change each April with the tax reform: about 3 to 5 days each year.
- **For one shop, the forms alone do not pay back:** 40 days against about ¥30,000 a year.
  They pay back as a product feature. Each paying shop saves the same amount, and "you
  need no accountant for the year end" is a reason to pay ¥9,800 a month.
- **The cost of an error.** The shop pays the tax that was missing, a penalty of 10% of it
  after an audit (5% when the shop corrects the return after the notice of an audit), and
  delay tax of 2.8% a year in 2026 and 3.2% in 2027 for the first two months, then 9.1% and
  9.5%. About 49,000 companies got a field audit in the last reported year (to June 2026),
  and 54,000 in the year before. A first year with a loss has no income tax to get wrong.
- **A loss year is not free.** The per-capita tax of a company in the 23 wards is ¥70,000 a
  year, with a loss too.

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

Read at the source on 13 December 2026. The rule table holds each number with its law
article and its page; this section gives what the design needs.

**Dates and routes**

- A company files within two months after its year end: the return of corporate tax, local
  corporate tax and the new defence special corporate tax, the consumption tax return, and
  the local return (法人税法 第74条, 消費税法 第45条, Tokyo tax office).
- A company may file on paper. Only a company with capital above ¥100M at the start of the
  year must use e-Tax (法人税法 第75条の4).
- In the 23 wards of Tokyo, one local return (第6号様式) goes to the Tokyo tax office. It
  holds the inhabitant tax, the business tax and the special business tax.
- A sole proprietor files the income tax return by 15 March and the consumption tax return
  by 31 March.

**What the 2026 reform changed**

- The small-company asset rule: cost under ¥400,000 (before: ¥300,000) for an asset from
  1 April 2026, to 31 March 2029. The yearly total stays ¥3M. The staff limit is 400.
- A new tax: the defence special corporate tax, 4% of the corporate tax above ¥5M a year,
  for a business year that starts from 1 April 2026. A shop with corporate tax of ¥5M or
  less pays none, but the return has its boxes.
- The invoice transition steps: 80% to 30 September 2026, 70% to 30 September 2028, 50% to
  30 September 2030, 30% to 30 September 2031. The limit for one seller is ¥100M a year for
  a period that starts from 1 October 2026. The engine's Japan pack already had these
  steps; they are now one list in the ledger contract, which the rule table reads.
- The 20% rule of a small invoice issuer ended with the periods of September 2026. A sole
  proprietor has a 30% rule for 2027 and 2028.
- The blue return deduction of a sole proprietor, from the return of 2027: ¥750,000 with
  e-Tax and books in the approved digital form, ¥650,000 with e-Tax, ¥100,000 on paper
  (before: ¥550,000 on paper).
- The special rate of 15% and the entertainment limit of ¥8M end with the business years
  that start to 31 March 2027. The next tax year needs a new read.

**Planned and not yet law: food at 1%**

- The Cabinet decided on 15 September 2026 to lower the consumption tax on food from 8% to
  1% (0.78% national, 0.22% local) from 1 April 2027 to 31 March 2029. The food is the food
  of the reduced rate: bread to take away is in, a meal at a table of the café is out
  (10%). The tax office says that this applies when the Diet passes the law. The list of
  passed laws of the finance ministry had no such law on 13 December 2026.
- A bakery then sells bread at 1% and still buys at 10% what is not food. The leaflet of
  the tax office says that the standard method gives a refund when the input tax is larger
  than the output tax. The plan of the government gives ways into that method: an exempt
  shop or a shop on the simplified method that sells food may file the change inside the
  period that holds 1 April 2027, and the two-year lock does not hold.
- The simplified method counts the input tax of food sales at 1% as equal to their output
  tax. The return gets new sheets; e-Tax takes them from 24 May 2027.
- The rows are in the rule table with the status `announced`. No return uses them before a
  person reads the law.

**e-Tax (national)**

- The tax office publishes the full specification for software makers, with no
  registration: the data format, the XML structure and the field list of each form, the
  XML schemas, the reception interface (HTTPS, XML and JSON), the signature rules and the
  taxonomy of the statements. The list was updated on 25 November 2026.
- The return data is XML. The statements go as XBRL or CSV and the account details as XML
  or CSV, not as a picture (令和8年国税庁告示第4号). A check page for the CSV files exists.
- The free program that loads these files (e-Taxソフト) runs on Windows only. The page of
  the tax office names no other free tool for the corporate tax return and the consumption
  tax return of a company. The web version runs on a Mac but does not take these returns.
- A return through e-Tax has the electronic signature of the representative: XML signature
  with RSA and SHA-256. The certificate is a company certificate of the registry (商業登記
  電子証明書) or the My Number card. The registry sells its certificate as a file: ¥1,100
  for 3 months, ¥3,800 for 12 months.
- An API exists, but it only reads messages and data. Login and sending use the reception
  interface. A maker asks for a test sending by e-mail.

**eLTAX (local)**

- The free program for the local return (PCdesk, download version) runs on Windows 11
  only. The web version runs on a Mac, but for the corporate local taxes it takes notices
  only, not returns. On a Mac, eLTAX takes the My Number card only.
- The local tax body gives its specification to a software maker that applies with its
  contact and product data; it may review the plan of the product. Two ways exist. File
  way: the software writes the XML of PCdesk, and the person signs and sends in PCdesk. API
  way: the software signs and sends with the modules of the body; the maker signs a pledge
  with a seal. The signature module is a Windows library.

**Not read**

- The attached sheets of the Tokyo return (the loss, the per-capita amount) and the eLTAX
  form layouts: they come with the application to the local tax body.
- The table of the Tokyo per-capita tax (a 9 MB file). The ¥70,000 is the sum of the two
  amounts of 地方税法 第52条 and 第312条.
- For the sole proprietor: the asset limits of the income tax law, the system needs of the
  free return page, and the 2026 changes of the income tax deductions. Phase 9 reads them.
- The system needs of the tool that asks the registry for a company certificate.

## Design

### 1. The year end in the engine

- **Fixed assets.** A list of assets: the date in use, the cost, the class, the useful life
  and the method. The engine posts the depreciation of each month or of the year as one
  entry. An asset comes from a purchase entry: the person marks the line, or the amount
  rule suggests it.
- **The fastest lawful write-off is the default.** Under ¥100,000: an expense. Under the
  small-asset limit of a blue-return small company (¥400,000 from 1 April 2026): an expense
  in the year, up to ¥3M a year. Under ¥200,000, when that total is used: three equal
  years. Above that: declining balance for a machine, a tool or a fixture, which is the
  method of the law when the company filed no choice; straight line for a building and for
  equipment attached to it, where the law allows no other. Each limit is a row of the rule
  table, and the lives and the rates of a bakery and a café are beside it. The person can
  choose a slower method.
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

The table of the first tax year is built (phase 1), as data in the Books contract
(`areas/books/contract/ui/`):

- `tax-rules.ts` is the shape of a row and the one way to read it (`taxRuleOn`). A row has
  a key, a value, a unit, the forms of books, the first and the last day, the date that
  these days compare with (the start of the business year, its end, the tax period, the
  calendar year or the day of the event), a status (`law` or `announced`) and its sources:
  the law article or the page, the address and the day of the read.
- `tax-rules-jp-2026.ts` holds 94 rows for a business year that starts from 1 April 2026
  to 31 March 2027, and the choices of the law with the lowest tax first: the write-off of
  an asset, the entertainment limit, the use of a loss, the consumption tax method, the
  six-month test and the blue return deduction.
- `tax-depreciation-jp.ts` holds the useful lives of 24 classes of a bakery and a café and
  the rates of each life from 2 to 50 years, from the text of the ministry order.
- `tax-forms-jp.ts` holds the form list of section 4.
- `pnpm lint:books-tax-rules` checks each row against its schema, the sources and the
  dates of one key. The dates of the invoice rules come from the ledger contract
  (`JP_INVOICE_STATES`), so the engine and the table cannot differ.

The checks:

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

**A small company** (capital of ¥100M or less, one place in the 23 wards of Tokyo):

| Return          | Form                                                                                   | Who needs it                                                  |
| --------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Consumption tax | 第一表, 第二表                                                                         | Each taxable shop. An exempt shop has no return               |
| Consumption tax | 付表1-3, 付表2-3                                                                       | The standard method                                           |
| Consumption tax | 付表4-3, 付表5-3                                                                       | The simplified method                                         |
| Consumption tax | 付表6                                                                                  | The 20% rule or the 30% rule of a small invoice issuer        |
| Corporate tax   | 別表一: the return, with the local corporate tax and the defence special corporate tax | Each company                                                  |
| Corporate tax   | 別表二: the test of a family company                                                   | Each company                                                  |
| Corporate tax   | 別表四: from the profit of the books to the income                                     | Each company                                                  |
| Corporate tax   | 別表五(一), 別表五(二): retained earnings; taxes paid                                  | Each company                                                  |
| Corporate tax   | 別表六(一): income tax withheld                                                        | A company with bank interest                                  |
| Corporate tax   | 別表七(一): losses                                                                     | A loss in the year or in an earlier year                      |
| Corporate tax   | 別表十五: entertainment costs                                                          | A company with such costs                                     |
| Corporate tax   | 別表十六(一), (二): depreciation                                                       | Assets on straight line; assets on declining balance          |
| Corporate tax   | 別表十六(六): deferred assets                                                          | For example the founding costs                                |
| Corporate tax   | 別表十六(七), (八)                                                                     | The small-company asset rule; three equal years               |
| Corporate tax   | 適用額明細書: the list of applied special measures                                     | The 15% rate or the asset rule: with no list, neither applies |
| Corporate tax   | The financial statements (XBRL or CSV through e-Tax)                                   | Each company                                                  |
| Corporate tax   | 勘定科目内訳明細書: the account details (XML or CSV)                                   | Each company                                                  |
| Corporate tax   | 法人事業概況説明書: the business outline                                               | Each company                                                  |
| Corporate tax   | 欠損金の繰戻しによる還付請求書                                                         | A loss that goes back to the year before                      |
| Local tax       | 第6号様式: the Tokyo return                                                            | Each company                                                  |
| Local tax       | 償却資産申告書, by 31 January                                                          | A shop with depreciable assets                                |

**A sole proprietor with a blue return** (phase 9): the income tax return (確定申告書), the
blue return statements (青色申告決算書, with the balance sheet), the same consumption tax
forms, and the yearly return of depreciable assets.

The source of each form is in `tax-forms-jp.ts`. The corporate forms are the set of the
tax office for a business year that ends from 1 April 2026. The consumption tax forms are
the draft of 9 October 2026 for the planned food rate; a period with sales at an old rate
uses the sheets 付表1-1, 1-2, 2-1, 4-1, 4-2 and 5-1 in their place.

- The order is fixed: the year-end entries, the consumption tax, the corporate tax, the
  local tax. Each step uses the result of the step before.
- A form that the shop does not need is not shown.
- A case outside the scope stops the return with one sentence that names the reason, for
  example income outside Japan. The shop then uses the accountant pack.

### 5. How the person files

Three routes, built in this order:

1. **Paper.** Pantry gives each form as a filled PDF in the layout of the tax office, and
   the statements. The person prints, signs and hands them in or sends them by post. This
   works for each small company and needs no other software.
2. **Files for e-Tax and eLTAX.** Pantry gives the statements and the account details as
   CSV in the format of the tax office, and the return data in the published XML format.
   The person loads them into the free program of the tax office and signs there. Both
   free programs run on Windows only, so this route is for a shop that has a Windows
   computer and a card reader, or a company certificate file.
3. **Direct sending from Pantry** (phase 8). The person signs in the browser with the
   company certificate file, and Pantry sends the return to e-Tax. See phase 8 for the
   size and the conditions.

A sole proprietor is different from 2027: a paper return has ¥550,000 less deduction than
e-Tax. Phase 9 gives the values for the free return page of the tax office.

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
- The engine knows the assets, the year and the statements. It gets the life and the
  method of an asset as data of the asset; it holds no tax rule. The rule table, the form
  list and the returns of Japan are in Books: the table in its contract package, so that
  the server and the page read the same rows. No other area imports a Books file.

## Cost of each tenant

- An idle Organisation: no cron, no alarm, no poll, no queue message and no socket from
  this plan. Its cost for 30 days is 0 rows and 0 requests.
- A year end: about 20 year-end entries, one row for the year close, and about 10 stored
  files in R2 for the filed copies. This happens one time a year.
- A PDF form is drawn in the browser. A calculation of a return reads the books and writes
  nothing.

## Phases

1. **The sources and the rule table.** Done on 13 December 2026: each rule read at its
   source, the rule table, the form list, the useful lives and the size of phase 8.
2. **The year end in the engine.** Fixed assets, depreciation, the year-end entries, the
   year close and the statements. About 7 days. _Built on 13 December 2026_, with the
   Assets and Year sheets and the tax entries of the year end.
3. **The checks and the list of dates.** About 4 days. _Built on 13 December 2026_, with
   the agent tools of design 6.
4. **The consumption tax return.** About 6 days: 2 more than the first plan, for the
   planned food rate of 1%. A year that holds 1 April 2027 has sales at 8% and at 1%, the
   simplified method has a new calculation, and the choice of the method changes. _Built on
   13 December 2026 for the rates of today_: the two worked examples of the tax agency to
   the yen. _Left:_ the rate of 1%, which is not law and has no tax category in the engine
   (D7), and the sum of the tax of each invoice (積上げ計算).
5. **The corporate tax return** and its attached forms. About 10 days: 1 more, for the
   defence special corporate tax and the claim of a loss carried back. _Built on 14
   December 2026_: 別表一, 四, 五(一), 五(二), 七(一), 十五, 十六(一), (二), (六), (七), (八)
   and the 適用額明細書. _Left:_ 別表二, 別表六(一), the columns ② and ③ of 別表四, the
   claim of a loss carried back.
6. **The local returns.** About 4 days. The attached sheets of the Tokyo return are not
   read; the estimate holds if they are the loss sheet and the per-capita sheet only.
   _Built on 14 December 2026_: 第6号様式, and the return of depreciable assets
   (償却資産申告書 and 種類別明細書) of a company and of a sole proprietor, with the value
   of each asset by the guide of the Tokyo tax office and the fixed asset tax as an
   estimate. _Left:_ a shop that owns its building, and a return by the general method
   with the rows of the last year only.
7. **Paper and the files.** About 5 days: 3 for the PDF of each form, 2 for the CSV and
   XML files. Build the PDF first. The files serve only a shop with a Windows computer.
   _Built on 14 December 2026_: the Returns sheet with a print of each form; the filled PDF
   of the corporate forms (別表一, 四, 五(一), 五(二), 七(一) and the schedules), the
   consumption tax forms (第一表, 第二表 and 付表 of each method) and 第6号様式, each on the
   blank form of the tax office with a list of the boxes to write by hand; and the CSV
   files of e-Tax for the statements (貸借対照表, 損益計算書 and, since the fixes of 14
   December 2026, 株主資本等変動計算書 in the same file, 法人税法施行規則 第35条 第2号)
   and five sheets of 勘定科目内訳明細書, one by one or in a ZIP file. The paper fill
   refuses a blank whose SHA-256 differs from the measured one, and a form of another
   tax period. _Left:_ the filled PDF of 青色申告決算書 and of the return of depreciable
   assets, the layouts of the consumption tax forms of a period from 1 October 2026, the
   sheets of 勘定科目内訳明細書 that the books cannot fill (the list names them), the legal
   name of the company in the files, and the XML of the return data, which only direct
   sending needs.
8. **Direct sending.** About 12 days for e-Tax, and a wait for the tax office. eLTAX is
   not sized and may not be possible; the local return stays on paper.
   - _What the work is:_ the login with the e-Tax number and password of the shop, the
     sending of the XML of phase 7 and the read of the receipt, through the Worker (about
     4 days); the XML signature in the browser with the company certificate file, so that
     the key does not leave the person's computer (about 3 days); the stored receipt and
     the messages on the page (about 2 days); the test rounds (about 3 days). The
     reception interface was read in part: the size can move by 4 days.
   - _What Kiji must do:_ ask the tax office for a test sending, by its e-mail form. No
     registration of the maker is needed for the specification. The read API needs an API
     key and an agreement to its terms; sending does not use it.
   - _What the shop needs:_ an e-Tax number, and a company certificate file from the
     registry (¥1,100 for 3 months, ¥3,800 for 12 months). No card reader.
   - _Not possible:_ a signature with the My Number card from the Pantry page. A web page
     cannot read the card; this needs a program on the person's computer.
   - _eLTAX:_ the sending way needs an application, a pledge with a seal, and the modules
     of the local tax body, and its signature module is a Windows library. Pantry runs in
     a browser and on Workers, so it cannot use that library. The documents of the
     sending way come only after the pledge; before that, the work has no size.
9. **The sole proprietor.** 青色申告決算書, the income return and the consumption tax
   return, with the values to enter on the free page of the tax office. About 6 days.
   _Built on 14 December 2026_: the four pages of 青色申告決算書（一般用）, the business
   boxes of the income return, the blue deduction of each way of filing (e-Tax is the
   default), the business tax as an estimate, the consumption tax due on 31 March, and
   the return of depreciable assets.
   _Left:_ a family employee (専従者給与) and the allowance for bad debts.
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
   of business; an exempt shop gets no return. When the food rate is law: a year with food
   sales at 8% and at 1% that ends in a refund.
4. Fixed assets: one asset for each write-off rule, with an asset from before and from
   after 1 April 2026 at ¥350,000, and the yearly limit of the small-asset rule; a slower
   method that the person chose stays.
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

The state on 14 December 2026: proofs 1 to 5, 7 and 8 pass (`books-year-end`,
`books-company-return`, `books-consumption-tax`, `books-year-checks`, `books-sole-return`,
`books-assets-return`, `books-year-agent` and the engine journey
`ledger-random-commands`). Proof 6 passes for the PDF (`books-paper-forms`: 22 filled
forms, no box missing) and for the format of the CSV files (`books-etax-files`); the run of
the files through the check page of the tax office waits for a person. Proof 9 passes.

## Decisions for the owner

### D1 — Which filer first

- **Recommendation:** the company first, then the sole proprietor. Kiji's own shop is a
  company. A new shop often has a loss in its first year, where an error costs almost
  nothing.
- **Cost:** the company needs about 40 days; the sole proprietor about 6 more. Most small
  cafés are sole proprietors, so the second route opens the larger group of shops.
- **Default:** the company first.

### D2 — How the first return is handed in

- **Recommendation:** on paper. It works with a Mac, it needs no card reader and no other
  program, and a small company may file on paper (confirmed in phase 1).
- **Cost:** the person prints about 30 pages one time a year and brings or posts them.
- **Found in phase 1:** the file route needs a Windows computer, because both free
  programs run on Windows only. So a shop with a Mac files on paper or by direct sending.
- **Default:** paper first, then the files, then direct sending (D8).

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

### D7 — The planned food rate of 1%

- **Recommendation:** build for it now. The rows are in the rule table as `announced`.
  Phase 4 builds the return for three rates, and the list of dates shows the choice of the
  method with its yen effect before the period that holds 1 April 2027. A bakery with the
  standard method can get a refund; an exempt shop gets none.
- **Cost:** about 2 days in phase 4. If the Diet does not pass the law, about 1 day of
  this work has no use.
- **Not in this plan:** the Register, the day close and the tax categories of the engine
  sell and post at 8% and 10% only. A sale at 1% from 1 April 2027 needs work in Commerce,
  Café and Plan 110. This is a plan of its own, and it has a fixed date.
- **Default:** build for it in phase 4.

### D8 — Direct sending

- **Recommendation:** decide after the first paper return. Then build e-Tax only, with the
  company certificate file, and keep the local return on paper: it is one form.
- **Cost:** about 12 days, a test request to the tax office, and ¥1,100 to ¥3,800 for the
  certificate of each shop. It saves each shop the print and the post of the national
  returns, and it is the only route with no paper for a shop with a Mac.
- **Default:** not built before the first return. The request for the eLTAX specification
  goes out when phase 6 starts, because that phase needs the form layouts.

## Not in this plan

| Item                                                     | Why                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Pay, the year-end adjustment of pay and the wage reports | Decision D5: phase 10 by default. Until then the list of dates names them    |
| A shop outside the scope                                 | A larger company, a group, more than one place, income outside Japan         |
| Help in a tax audit                                      | A tax accountant does this, when it happens                                  |
| A country other than Japan                               | Each country is a pack of its own, after a paying shop asks                  |
| A formal proof of the code                               | It checks code against our table, not our table against the law. See proof 8 |
| A sale at the planned food rate of 1%                    | Decision D7: the Register, the day close and the engine's tax categories     |
