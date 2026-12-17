---
title: Books
description: How Kiji Pantry keeps the books of a bakery or café in Japan, from the setup to the month close, the year end and the tax returns.
---

# Books

Books keeps the double-entry books of the shop inside Pantry, with the Japanese
chart of accounts and tax rules. Its aim is simple: the shop keeps its own books and
files its own returns, with no accountant and no accounting software.

Most entries come from Pantry itself: each closed shop day, each card payout, each
supplier bill and each bank line. A person checks what Pantry proposes, adds the
receipts, and closes each month. At the end of the business year, Books makes the
statements and fills the tax forms.

This guide describes Books as it works today. Open it in the Portal: **Books** (帳簿)
in the Pantry part of the sidebar.

## Who can do what

| Person   | What they can do in Books                                                       |
| -------- | ------------------------------------------------------------------------------- |
| Owner    | Everything that an admin can do, and download the archive before a delete       |
| Admin    | Set up the books, read them, add and correct entries, close months and the year |
| Operator | Add a receipt (also from the Register). An operator cannot read the books       |

Sous Chef, the agent, works through the same rules. It reads the books for an admin or
the owner, and it proposes each change on a card that a person confirms. See
[Sous Chef and the books](#sous-chef-and-the-books).

## The ideas behind the books

### Each entry balances

An entry has two or more lines. Each line names an account and an amount on the debit
or the credit side. The debits and the credits of an entry must be equal. Books refuses
an entry that does not balance.

### An entry never changes

When an entry is wrong, Pantry does not edit it in place. It posts a **reversal** (the
same lines on the other side) and a **corrected entry** in one step. The old entry stays
in the books. The Journal hides reversed entries until you turn on **Show reversed
entries**. This keeps a full history, as the Japanese rules for electronic books
(電子帳簿保存法) ask.

### Each entry has a source

Each entry records where it came from: a shop day, a payout, a receipt, a bank line, a
fixed entry, the month close. Pantry uses the source to post each thing one time only.
If a shop day or a bank file arrives two times, the second time posts nothing.

### Pantry proposes, a person confirms

Most entries that Pantry prepares are **rows that wait** at the top of the Journal. A
person checks each row, then chooses **Confirm** or **Not for the shop**. Two kinds of
entries post by themselves:

- the entry of a closed shop day; and
- a small receipt under the limit in **Settings** (**Posts by itself**: never, under
  ¥5,000 or under ¥10,000; the default is under ¥10,000).

### Each document is kept

Each receipt photo, bill, contract, statement file and payroll file is a document of the
books. Books keeps the file, its date of arrival and its fingerprint (SHA-256), and links
it to the entries that it proves. The **Documents** sheet finds a document by date,
amount and counterparty, as the rules for electronic books ask.

### Money has places

Some accounts have **sub-accounts**, so that each place of money adds up on its own:

| Account                      | Sub-accounts                                          |
| ---------------------------- | ----------------------------------------------------- |
| Cash (現金)                  | Drawer (レジ) and Safe (金庫)                         |
| Ordinary deposits (普通預金) | One for each bank account                             |
| Other payables (未払金)      | One for each card, and one for each member who paid   |
| Accounts payable (買掛金)    | One for each supplier                                 |
| Accounts receivable (売掛金) | One for each payment provider, such as Square         |
| Sales (売上高)               | In the shop (店頭), online (通販) and shipping (送料) |

The month close counts the cash of the drawer and of the safe to the yen. So each line
of Cash must name the drawer or the safe.

### Months close in order

A month is open until a person closes it. A month can close from the day after its last
day, and only when each month before it is closed. **A closed month never opens again.**
A correction after the close goes into an open month.

## What comes into the books by itself

| From                            | When                                             | What Books posts                                                                                                                 |
| ------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| The Register: **Close the day** | Each time someone closes a shop day              | One entry for the day (日計): sales by tax rate and channel, each payment type, refunds, the cash count and the cash to the safe |
| Square payouts                  | **Post the payouts**, or the month close         | One entry for each payout: the money to the bank, Square's fee, and what Square owed the shop                                    |
| Bank and card statements        | Each time you upload a CSV file                  | A matched entry for each line that a rule knows; a row that waits for each other line                                            |
| Supplier bills in the Inbox     | When Sous Chef reads a supplier's email          | A row that waits, with the supplier and its T-number from the Supplier Directory                                                 |
| A receipt photo                 | After **Add a receipt**                          | Sous Chef reads the date and the lines one time, and the row waits (or posts under the limit)                                    |
| Fixed entries                   | **Post the fixed entries**, or the month close   | One entry for each contract: rent, insurance, a subscription or a loan payment                                                   |
| Kitchen stock                   | **Post the month-end stock**, or the month close | The value of ingredients, finished goods and supplies at the month end                                                           |
| A payroll file                  | Each time you upload one                         | One entry for each pay run. Pantry does not calculate pay                                                                        |

KOMOJU and GMO payouts come in through the bank statement. Their row waits for the fee
from the provider's statement.

## The Books page

The page is one workbook with seven sheets. The heading has the sheet tabs, the gear
for **Settings**, and the two actions of every day: **Add a receipt** and **New entry**.

| Sheet     | What it shows                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Journal   | Each entry of the month (仕訳帳), newest first, and the rows that wait on top. Double-click a cell to correct an entry                   |
| Accounts  | The trial balance of the month (残高試算表). Open an account to see its ledger (総勘定元帳). Also the bills to pay and the fixed entries |
| Documents | Each document of the books, of every month, with a search                                                                                |
| Close     | The work of the month end: statements, payouts, fixed entries, stock, wages, the checks and the close                                    |
| Assets    | The fixed assets and their write-off                                                                                                     |
| Year      | The statements of the business year and what keeps the year open                                                                         |
| Returns   | The tax returns of the business year, with their forms                                                                                   |

The toolbar shows the month, its state (open, closing or closed) and the next tax date.
Press the tax date to see each date of the year.

## Set up the books

The first time, the Books page shows the setup form. Think about each choice before you
save it: **you cannot change the setup later.**

1. Choose the form of the business: a company or a sole proprietor.
2. Choose the first month of the business year. The default is April.
3. Choose the first month of the books. It can be up to 12 months before this month,
   or up to 2 months after it.
4. Choose the consumption tax method: standard, simplified or exempt.
5. If the books start inside a business year, tell Pantry when the business began.
6. Type the opening balances on the first day of the books:
   - Cash: put the cash of the Register in the **Drawer**, and other cash in the **Safe**.
     The drawer must hold the cash that the first shop day starts with.
   - Ordinary deposits (普通預金): one line for each bank account. Type the bank's name
     on each line. Each name becomes a bank account of the books.
   - Capital: capital stock (資本金) for a company, or the owner's capital (元入金) for a
     sole proprietor.
   - Any other balances, such as a loan.
7. Make sure that the debits equal the credits, then save.

If the opening balances are wrong after the setup, correct the opening entry in the
Journal, as any other entry.

## Every day

### Close the shop day

At the end of the day, open the **Register** and choose **Close the day**. Count the
cash, set the float for the next day and record the leftovers. Pantry then posts the
entry of the day by itself. You do not type sales into the books.

### Add each receipt

Choose **Add a receipt** on the Books page, or in the Register. Add one photo (JPEG, PNG
or WebP) or PDF, at most 10 MB, and say who paid:

| Who paid            | What the entry owes                                        |
| ------------------- | ---------------------------------------------------------- |
| **From the drawer** | The cash of the drawer                                     |
| **Shop card**       | The card, until the card statement pays it                 |
| **I paid**          | The owner or the member who paid, until the shop pays back |
| **Bill, pay later** | The supplier, until the shop pays the bill                 |

If you have no receipt, choose **I have no receipt** and say who was paid and why.
Sous Chef reads a photo one time to fill the date, the amounts and the tax rates. A PDF
is not read: a person types its lines.

### Check the rows that wait

Open the **Journal**. The rows that wait are on top, with a count on the tab. For each
row, check the account, the tax rate and the amount against the document. Then choose
**Confirm**, or **Not for the shop** for a cost that is not the shop's.

If the paper shows the seller's T-number (適格請求書発行事業者登録番号), type it in the
field of the row. Books uses it to find how much consumption tax the shop can deduct.

### Pay supplier bills

On the **Accounts** sheet, **Bills to pay** lists each supplier with its open bills.
Choose **Pay** for one bill or **Pay all** for a supplier. Say where the money came
from and the bank's transfer fee, then choose **Record the payment**. When the bank
statement shows a transfer to a supplier, Books can also match it to the open bills by
itself.

## Every month

When a month has ended, open the **Close** sheet. Work from the top down.

1. **Add the bank accounts and cards** one time: **Add a bank account** and **Add a
   card** (with its closing day and its holder).
2. **Upload the statement** of each bank account and card: the CSV file from the bank or
   the card company. Books reads UTF-8 and Shift_JIS. It knows the columns of many
   Japanese banks and cards. For another file, it asks once which column is which.
3. **Answer each line that waits.** Books matches each line that it can: payouts, pay
   runs, card receipts, fixed entries, bank fees, cash between the safe and the bank,
   supplier bills and card payments. For each other line, choose **Add a receipt** or
   **No receipt**. For a KOMOJU or GMO payout, type the fee from the provider's
   statement. Sous Chef can ask the right person in Slack for a missing receipt.
4. **Post the payouts**, **Post the fixed entries** and **Post the month-end stock**.
   You can skip this step: the close posts them too.
5. **Upload a payroll file** if the shop pays wages. Use the totals of each pay run
   from your payroll program.
6. **Count the cash in the safe** and type the amount.
7. Read the checks, then choose **Close** and the month. Confirm the question.

The close runs these checks. If one fails, nothing posts and the month stays open.

| Check             | What it asks                                                    |
| ----------------- | --------------------------------------------------------------- |
| Earlier months    | Each month before it is closed                                  |
| Opening           | The books have their opening entry                              |
| Closed shop days  | Each day with sales has a close in the Register                 |
| Day entries       | Each closed day has its entry (the close posts a missing one)   |
| Nothing waits     | No row of the month waits, and each payout is read              |
| Places of money   | Each yen of Cash names the drawer or the safe                   |
| Drawer            | The drawer equals the float of the last closed day              |
| Safe              | The safe equals your count. A difference can post to 現金過不足 |
| Each bank account | The books equal the closing balance of the statement            |
| Each card         | The books equal the card statement of the cycle                 |

**Download the month** gives one ZIP file of the month: the journal, the trial balance,
the list of documents with their files, the waste list and the stock list. After the
close, the Close sheet keeps the file of the month. Keep it, or give it to anyone who
needs to see the month.

### Fixed entries

A fixed entry is a contract that the shop pays each month: rent, insurance, a
subscription or a loan. Add it one time on the **Accounts** sheet with **Add a fixed
entry**: the amount, the day of the month, the bank account that pays it and the
contract file. For a loan, upload the repayment schedule (返済予定表) of the bank as a
CSV file. Pantry then posts the entry each month, and the bank line matches it.

## The year end

### Fixed assets

On the **Assets** sheet, choose **Add an asset** for equipment, a vehicle or another
asset that the shop keeps for more than a year. Books lists the ways that the law allows
for that cost, with the largest write-off of the first year first:

- under ¥100,000: an expense of the year;
- under the limit for a small company (¥400,000 for an asset from 1 April 2026), up to
  ¥3,000,000 a year: the whole cost in the first year;
- under ¥200,000: equal parts over 36 months;
- any cost: over the life of the asset, by the declining balance or the straight line;
- founding and opening costs (開業費): any amount, in any year.

The close of the last month of the year posts the write-off of each asset.

### Close the year

The **Year** sheet shows the balance sheet (貸借対照表), the profit and loss statement
(損益計算書) and the changes in equity, as the books are now. It also lists what keeps
the year open. When the last month is closed and you have passed or accepted each item,
choose **Close the year** on the Close sheet. **A closed year never opens again.**

### File the returns

The **Returns** sheet shows each return of the year in the order that you file them:

- a company: the consumption tax, the corporate tax and the Tokyo return;
- a sole proprietor: the consumption tax and the income tax.

Each return shows its totals, its due date and its forms, box by box, with the source of
each amount. Type the facts of the year that the books cannot know. Then choose
**Print** for a plain sheet of the boxes, or **Filled PDF** for the tax office's own
form with the amounts in place. The page lists each box that you write by hand.

A company that files through e-Tax also downloads the statements and the account
details (勘定科目内訳明細書) as e-Tax CSV files, and loads them into e-Taxソフト.

## Sous Chef and the books

Ask Sous Chef in the Portal chat or in Slack. It can:

- read the books: the trial balance, an account, the entries, the documents, the open
  bills, the fixed entries, the statements and the year;
- turn a message with a receipt into a row that waits;
- propose the reversal or the correction of an entry;
- propose a new fixed entry, a new asset, the payment of a supplier's bills, the post of
  the payouts, a new receipt limit and the year close;
- close a month for an admin, with the count of the safe, when each check passes.

Each change that Sous Chef proposes is a card. An admin or the owner confirms the card.
The entry names the person who asked.

## What Books does not do

- **Calculate pay.** Use a payroll program, then upload its file.
- **Export to freee, Money Forward or Yayoi.** The shop does not need them. The month
  file has a plain journal CSV for anyone who still needs one.
- **Post gift card sales.** This comes with the gift card work of the Register.
- **Read a PDF receipt.** Sous Chef reads photos only.
- **Send the returns.** You print them or load the e-Tax files into e-Taxソフト.
- **Start the books again.** The setup is fixed. Correct the opening entry instead.

## Words used in the books

| Term                       | Meaning                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| 仕訳帳 (journal)           | The list of each entry, in date order                                                         |
| 残高試算表 (trial balance) | Each account with its balance before the month, its debits, its credits and its balance after |
| 総勘定元帳 (ledger)        | The lines of one account, with a running balance                                              |
| 日計 (day entry)           | The entry of one closed shop day                                                              |
| 仮払金                     | Money paid out of the drawer that a receipt still has to explain                              |
| 未払金                     | What the shop owes for a card charge or to a member who paid                                  |
| 買掛金                     | What the shop owes to a supplier for a bill                                                   |
| 売掛金                     | What a payment provider owes the shop until its payout arrives                                |
| 現金過不足                 | A difference between the counted cash and the books                                           |
| T-number                   | The registration number of a qualified invoice issuer: T and 13 digits                        |
| Float                      | The cash that the drawer starts a day with                                                    |
