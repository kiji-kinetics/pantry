# Plan 113 — The year end and the tax return that the shop files itself

Status: open. The year close, the returns, the filled paper forms and the e-Tax CSV files
are built: read [BKS-01](specs/areas/books/01-books.md). This plan holds only the work that
is not built.

## Goal

Pantry saves the baker as much money as possible. The baker keeps the books, makes each
filing and files, and pays for no tax accountant and no accounting software (the owner's
objective). Four parts are missing: the planned food rate of 1%, pay, direct sending, and the
forms that Books does not fill.

These rules of BKS-01 hold for each part:

- A rate, a limit or a date is a row of the rule table with its source, not a branch in code.
- The person decides, signs and files.
- No part adds a cron trigger, an alarm or a poll.

Each tax fact below was read at its source on 13 December 2026. Read it again before you
build on it.

## Part 1 — The planned food rate of 1% (fixed date: 1 April 2027)

**The facts**

- The Cabinet decided on 15 September 2026 to lower the consumption tax on food from 8% to
  1% (0.78% national, 0.22% local). The period is 1 April 2027 to 31 March 2029. It applies
  when the Diet passes the law. It was not law on 13 December 2026.
- The food is the food of the reduced rate. Bread to take away is in. A meal at a table of
  the café is out (10%). Newspapers stay at 8%.
- A bakery then sells bread at 1% and still buys at 10% what is not food. The standard
  method gives a refund when the input tax is larger than the output tax.
- An exempt shop, or a shop on the simplified method, that sells food may change its method
  inside the period that holds 1 April 2027. The two-year lock does not hold for it.
- The simplified method counts the input tax of food sales at 1% as equal to their output
  tax.
- The return gets new sheets, and e-Tax takes them from 24 May 2027. A period with sales at
  an old rate uses 付表1-1, 1-2, 2-1, 4-1, 4-2 and 5-1.

**What exists.** One row of the rule table, `consumption.rate.food_temporary.national`, with
the status `announced`. No return may use it before a person reads the law and changes the
status.

**What is missing**

1. The sale. The shop day knows only 0%, 8% and 10% (`shopDayRatePercent` in
   `packages/commerce-contracts/src/records/api-shop-day.ts`). The product, the Register, the
   receipt and a refund need the new rate too. This is work in Commerce and Café, and it
   needs a plan of its own.
2. The posting. The Japan pack of the engine (`services/ledger/src/packs/jp/tax.ts`) needs
   tax categories for sales, returns and purchases at 1%. The day close
   (`areas/books/server/day-close.ts`) needs their mapping.
3. The return. A year that holds 1 April 2027 has food sales at 8% and at 1%. The return
   needs the new sheets and the new calculation of the simplified method. About 2 days.
4. The list of dates. It names the choice of the method for the next year. It does not know
   the change inside the period that holds 1 April 2027.
5. The blank forms of a period from 1 October 2026 (see part 4).

## Part 2 — Pay

A shop with one employee must calculate pay, withhold tax and insurance, adjust the tax at
the year end and send the yearly reports. Today Pantry calculates no pay: an admin uploads
the CSV file of a payroll program (BKS-01, "Wages").

- **Pay:** from the withholding table and the insurance rates, as rows of the rule table.
- **The pay slip** of each person.
- **The year-end adjustment** (年末調整).
- **The yearly reports** to the tax office and to the city.

The size is about 12 days, and then about 2 days each year for the new rates.

## Part 3 — Direct sending to e-Tax

Today the person prints the forms, or loads the CSV files into the free program of the tax
office. That program runs on Windows only. Direct sending is the only route with no paper for
a shop with a Mac.

**The facts**

- The tax office publishes the full specification with no registration: the data format, the
  fields of each form, the XML schemas, the reception interface and the signature rules.
- The return data is XML. Books does not make it. The statements and the account details go
  as CSV, which Books makes.
- The login and the sending use the reception interface (HTTPS). The API of e-Tax only reads
  messages and data.
- The return has an XML signature with RSA and SHA-256. The company certificate (商業登記
  電子証明書) is a file: ¥1,100 for 3 months, ¥3,800 for 12 months.
- A web page cannot read a My Number card. So a shop signs with the company certificate.

**The work, about 12 days** (the reception interface was read in part, so the size can move
by 4 days)

1. Make the XML of the return data.
2. Log in with the e-Tax number and the password of the shop, send the return and read the
   receipt, through the Worker.
3. Sign in the browser with the certificate file. The key does not leave the computer of the
   person.
4. Store the receipt in the books and show the messages on the page.
5. Do the test rounds. Kiji asks the tax office for a test sending, with its e-mail form.

**The local return stays on paper.** eLTAX needs an application and a pledge with a seal. Its
signature module is a Windows library, which a browser and a Worker cannot use. Its documents
come only after the pledge, so the work has no size.

## Part 4 — Forms and cases that Books does not fill

The person writes these by hand today. Build one when a shop needs it.

- **Corporate tax:** 別表二, 別表六(一), 法人事業概況説明書, the claim of a loss carried back
  (欠損金の繰戻しによる還付請求書), the columns ② and ③ of 別表四, and the code numbers of
  適用額明細書.
- **Tokyo return:** 第6号様式別表4の3, and 別表14 for a company at the excess rates.
- **Account details:** the sheets that the books cannot fill, and the legal name of the
  company in the files. The list of the files names each column that a person types.
- **Consumption tax:** the sum of the tax of each invoice (積上げ計算). A shop that adds up its
  sales tax by receipt must add up its purchase tax by entry too.
- **Filled PDF files:** 青色申告決算書, the return of depreciable assets, and the consumption
  tax forms of a period from 1 October 2026. The tax office had only a draft of the last ones
  on 9 October 2026.
- **Sole proprietor:** a family employee (専従者給与) and the allowance for bad debts.
- **Depreciable assets:** a shop that owns its building, and the general method, which hands
  in the rows of the last year only.
- **Filed copies:** the books keep no copy of a filed form and no receipt of the tax office
  as a document of its own kind.
- **Tax credits:** for example for a wage rise. Each one adds forms and facts that Pantry does
  not have: about 2 to 3 days for each credit, and its yearly changes.

## A step for a person

Before a shop files with the CSV files, a person runs each file one time through the check
page of the tax office (CSVファイルチェックコーナー).

## Proof

- **Part 1:** a year with food sales at 8% and at 1% that ends in a refund, in
  `books-consumption-tax.test.ts`. The expected numbers come from a worked example of the tax
  office.
- **Part 2:** a year of pay with its adjustment, against the published tables.
- **Part 3:** the signed XML passes the published schemas, and one test sending passes at the
  tax office.
- `idle-tenant-cost.test.ts` stays at zero.

## Decisions of the owner

| Question        | Recommendation                                                                  | Default                           |
| --------------- | ------------------------------------------------------------------------------- | --------------------------------- |
| Food rate of 1% | Build for it now. If the law does not pass, about 1 day of the work has no use  | Build for it                      |
| Pay             | Build it. Without it, the shop buys pay software or pays an office              | After the first company return    |
| Direct sending  | Decide after the first paper return. Then e-Tax only, with the certificate file | Not built before the first return |
| Tax credits     | After the first return                                                          | None                              |

## Not in this plan

- A larger company, a group, more than one place of business, or income outside Japan.
- Help in a tax audit: a tax accountant does this.
- A country other than Japan: each country is a pack of its own.
