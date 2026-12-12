# Journal import formats of freee, Money Forward and Yayoi

The facts that the three journal writers of the Japan pack need (Plan 110, phase 4, section
6). Read on 12 December 2026 from the help pages of each product and from the freee sample
file (links at the end). Money Forward gives its sample file only after sign-in, and Yayoi
publishes none. A statement that no page and no sample gave is marked **to confirm**: the
writer does not use it until a file that the product accepts confirms it.

## The three files

|                        | freee (振替伝票, 他社会計ソフト仕訳のインポート)                        | Money Forward クラウド会計 (仕訳帳)                               | Yayoi (弥生インポート形式)                                                                                          |
| ---------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Header row             | Yes: the first cell is `[表題行]`; each data row starts with `[明細行]` | Yes: row 1 is the label row of the sample, kept as it is          | No: each line is one row of an entry. A line that starts with `#` is a comment                                      |
| Columns                | 33, in the order of the sample; the import screen maps each column      | 27 fixed columns, A to AA                                         | Desktop: 25 fixed columns, A to Y. Online: 27, A to AA                                                              |
| Date                   | `YYYY/MM/DD`                                                            | `yyyy/MM/dd`                                                      | `2019/07/01`, `20190701` and others; half-width digits                                                              |
| Encoding               | UTF-8 without a BOM, or Shift-JIS: the two samples hold the same text   | **To confirm** (Plus offers Shift-JIS and UTF-8)                  | Desktop: "ANSI", not "CSV UTF-8" (Shift_JIS on a Japanese Windows). Online: Shift-JIS only                          |
| Line end               | CRLF; the sample has no line end after its last row                     | **To confirm**                                                    | A line end after each row (the page does not name CRLF)                                                             |
| Quoting                | Only a field with a comma, in double quotes                             | **To confirm**                                                    | Desktop: a field with a comma, in double quotes. Online: a comma in a field stops the import, also in quotes        |
| One entry of many rows | Rows with the same `伝票番号`                                           | Rows with the same `取引No` and `取引日`, debits equal to credits | `識別フラグ`: 2110 first row, 2100 middle row, 2101 last row                                                        |
| One entry of one row   | One row                                                                 | One row                                                           | 2111 (desktop), or 2000 (a row that is not a slip)                                                                  |
| Limits                 | 64 MB, 50,000 rows a file; about 400 rows an entry                      | `取引No` up to 9 digits                                           | Desktop: amount 11 digits. Online: 1.0 MB and 1,000 rows a file, 20 rows an entry, amount 9 digits, no minus amount |
| A second import        | Adds new journals                                                       | Adds new journals; none is updated                                | Adds new journals (**to confirm**)                                                                                  |

## freee

Columns in the order of the sample:

`[表題行]`, `日付` (required), `伝票番号` (required, up to 20 half-width digits),
`決算整理仕訳` (`1` for a closing entry), `借方勘定科目` (required), `借方科目コード`,
`借方補助科目`, `借方取引先`, `借方取引先コード`, `借方部門`, `借方品目`, `借方メモタグ`,
`借方セグメント1`, `借方セグメント2`, `借方セグメント3`, `借方金額` (required),
`借方税区分`, `借方税額`, then the same 15 `貸方…` columns, then `摘要` (up to 1,024
characters).

- The code columns serve the import by code, and the segments need a higher plan. The
  writer leaves them blank.
- One side of a row may be empty: all its columns stay blank. The sample has such rows in
  each entry of many rows.
- `メモタグ` holds several tags with a comma between them, so the field is in quotes:
  `"請求書を添付,要確認"`.
- The sample gives the tax-included amount and fills the tax: `1100000` with `100000` for
  `課税売上10%`. A `対象外` side has the tax `0`.
- `借方税額` and `貸方税額` are required for 税抜経理. With 税込経理 the import screen can
  calculate them ("全ての金額が内税(税込) ※税額自動計算あり").
- The amount is the tax-included amount with 内税, and the tax-excluded amount with 外税, as
  the person chooses in "税額の扱い".
- Do not use the account `複合`: a year with it cannot close. Use `諸口`.
- An account or a partner that freee does not know is added at the import.
- The sample repeats the `摘要` of an entry on each of its rows; freee keeps one `摘要` for
  each entry.

## Money Forward

Columns in order: `取引No`, `取引日`, `借方勘定科目`, `借方補助科目`, `借方部門`,
`借方取引先`, `借方税区分`, `借方インボイス`, `借方金額(円)`, `借方税額`, `貸方勘定科目`,
`貸方補助科目`, `貸方部門`, `貸方取引先`, `貸方税区分`, `貸方インボイス`, `貸方金額(円)`,
`貸方税額`, `摘要`, `仕訳メモ`, `タグ`, `MF仕訳タイプ`, `決算整理仕訳`, `作成日時`,
`作成者`, `最終更新日時`, `最終更新者`.

- Required: `取引日`, `勘定科目`, `金額`. In an entry of many rows, the account and the
  amount of a side may be blank.
- `借方税額` and `貸方税額`: write `0` or leave them blank.
- `取引No`: kept when it is free in the business year, else the next free number.
- Only dates inside the business year that is open in Money Forward import.
- Lengths: account and sub-account 30, department 20, partner 255, `摘要` 200,
  `仕訳メモ` 200. The last four columns are not read.
- `決算整理仕訳`: any text marks a closing entry, and its date becomes the year end.
- `インボイス` (purchases): blank or `適格`; `80％控除` from 1 October 2023; `70％控除` from
  1 October 2026; `50％控除` from 1 October 2028; `30％控除` from 1 October 2030;
  `控除なし` from 1 October 2031. The import page and the FAQ of the column print a
  full-width `％` (**to confirm** in a file).
- Money Forward also imports the Yayoi file (各種設定 > 他社ソフトデータの移行 > 弥生会計).
  Its guide for a move from freee asks for that file when the 経理方式 of Money Forward is
  税込 or 税抜(内税). So the Yayoi writer can serve a Money Forward shop until the open
  facts of the Money Forward file are confirmed.

## Yayoi

Desktop columns (A to Y): `識別フラグ` (required), `伝票No.`, `決算`, `取引日付`
(required), `借方勘定科目` (required), `借方補助科目`, `借方部門`, `借方税区分` (required),
`借方金額` (required), `借方税金額`, `貸方勘定科目` (required), `貸方補助科目`,
`貸方部門`, `貸方税区分` (required), `貸方金額` (required), `貸方税金額`, `摘要` (64),
`番号`, `期日`, `タイプ` (required), `生成元`, `仕訳メモ`, `付箋1`, `付箋2`, `調整`
(required).

- Each line has exactly 25 items, or the import stops. If the last item is blank, the line
  ends with `""` or `,`.
- The online product has 27 columns: it does not read `伝票No.`, the departments, `番号`,
  `期日`, `タイプ`, `生成元`, `仕訳メモ`, `付箋2` and `調整`, and it adds `借方取引先名` and
  `貸方取引先名` (15 characters). Its `摘要` keeps 30 characters, and an entry has at most
  20 rows.
- An empty side of a row in an entry of many rows takes the tax category `対象外`. Online,
  the first row of an entry needs both a debit and a credit account.
- The amounts include the tax. With 税抜経理 the tax amount is required, because Yayoi
  does not calculate it.
- An entry of many rows takes the date of its first row.
- Online refuses the accounts `複合` and `取引手段`, each account that starts with `製`
  (the cost of manufacture), a minus amount and an entry whose debits and credits differ.
- Online takes a tax amount only on the 課税売上, 課税売返, 課税売倒, 課税売回, 課税仕入
  and 課税仕返 categories, and an invoice kind only on 課税仕入 and 課税仕返. The debit and
  the credit of a row take the same invoice kind and credit. `仮払消費税等` takes only
  `100%`.
- The invoice kind and the credit are optional: without them Yayoi judges them from the
  date and the account. Its judgment of 少額特例 works on each row, not on the entry, so
  the writer always writes them.

## Tax categories

The ledger keeps one tax category for each line and one invoice state for each purchase
line (`services/ledger/src/packs/jp/tax.ts`). The writer of each product names them so:

| Pack code                       | freee                                                   | Money Forward (正式名称)                                        | Yayoi, 税込経理 (税抜: `内` for `込`)                     |
| ------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `sales_10`                      | `課税売上10%`                                           | `課税売上 10%`                                                  | `課税売上込10%`                                           |
| `sales_8_reduced`               | `課税売上8%（軽）`                                      | `課税売上 (軽)8%`                                               | `課税売上込軽減8%`                                        |
| `sales_export`                  | `輸出売上`                                              | Short name `輸売 0%` (the list gives no 正式名称)               | `輸出売上`                                                |
| `sales_non_taxable`             | `非課売上`                                              | `非課税売上`                                                    | `非課売上`                                                |
| `sales_return_10`               | `課税売返10%`                                           | `課税売上-返還等 10%`                                           | `課税売返込10%`                                           |
| `sales_return_8_reduced`        | `課税売返8%（軽）`                                      | `課税売上-返還等 (軽)8%`                                        | `課税売返込軽減8%`                                        |
| `purchase_10`, 適格             | `課対仕入10%`                                           | `課税仕入 10%`, インボイス blank                                | `課対仕入込10%適格`                                       |
| `purchase_8_reduced`, 適格      | `課対仕入8%（軽）`                                      | `課税仕入 (軽)8%`                                               | `課対仕入込軽減8%適格`                                    |
| `purchase_*`, 経過措置 80%      | `課対仕入（控80）10%`, `課対仕入（控80）8%（軽）`       | インボイス `80％控除`                                           | `課対仕入込10%区分80%`, `課対仕入込軽減8%区分80%`         |
| `purchase_*`, 経過措置 70%      | `課対仕入（控70）10%`, `…（軽）`                        | インボイス `70％控除`                                           | `課対仕入込10%区分70%`                                    |
| `purchase_*`, 経過措置 50%, 30% | `（控50）`, `（控30）` in the same place                | `50％控除`, `30％控除`                                          | `区分50%`, `区分30%`                                      |
| `purchase_*`, 少額特例          | As 適格, with the メモタグ `少額特例`                   | インボイス `適格`                                               | `課対仕入込10%区分100%`, `課対仕入込軽減8%区分100%`       |
| `purchase_*`, 控除不可          | `対象外` (from October 2031 the page gives this)        | `控除なし` (from October 2031 only); before that **to confirm** | `課対仕入込10%区分控不`                                   |
| `purchase_non_taxable`          | `非課仕入`                                              | `非課税仕入`                                                    | `非課仕入`                                                |
| `purchase_return_10`            | `課対仕返10%`                                           | `課税仕入-返還等 10%`                                           | `課対仕返込10%`, with the invoice part of the purchase    |
| `purchase_return_8_reduced`     | `課対仕返8%（軽）`                                      | `課税仕入-返還等 (軽)8%`                                        | `課対仕返込軽減8%`, with the invoice part of the purchase |
| `not_taxable`, `outside_scope`  | `対象外` (or `対外売上`, `対外仕入` to keep them apart) | `対象外売上` or `対象外仕入`, by the side                       | `対象外`                                                  |

- freee writes its parentheses and `（軽）` in full width, and its `%` in half width. The
  sample confirms `課税売返8%（軽）`, `課対仕返8%（軽）` and `非課売上`.
- Money Forward takes the 正式名称 or the 省略名 (`課売 10%`, `課仕 10%`, `課売 (軽)8%`).
  A name that it does not know falls back to the tax category of the account.
- Yayoi builds one string from the category, the method (`込` 税込, `内` 税抜 内税, `外`
  外税, `別` 別記, desktop only), the invoice kind (`適格`, `区分`) and the credit
  (`100%`, `80%`, `70%`, `50%`, `30%`, `控不`).
- The writer takes the credit step of 経過措置 from the date of the entry, as the pack
  does. Money Forward takes each インボイス value only from its first date, and Yayoi says
  that the rate depends on the date.
- 少額特例 needs no invoice. freee keeps the full-credit category and asks for a memo tag
  that names the rule. Money Forward marks the line `適格`. Yayoi marks it `区分` with the
  credit `100%`.

## For the writers

- One map for each product turns a pack code, an invoice state and a date into the name
  above. A name marked **to confirm** stops the writer with a named error.
- An entry of more rows than the limit of the product (Yayoi online: 20) cannot go in one
  slip. The writer refuses it and names the entry; it does not split it.
- A Yayoi file for the online product holds at most 1,000 rows. A month with more rows
  goes into numbered files, each of whole entries.
- The Yayoi writer puts first the row that has both a debit and a credit account. It
  turns a half-width comma in a text into a full-width `，`, because the online product
  refuses it even in quotes.
- The ledger has no account `複合`: a day of sales is one entry of many rows in each
  product.

## Sources

- freee: [他社会計ソフトから仕訳データを移行する](https://support.freee.co.jp/hc/ja/articles/50792412666137)
  (updated 30 October 2026) and its two sample files,
  [仕訳インポート（Shift-JIS）.csv](https://support.freee.co.jp/hc/ja/article_attachments/57286346837657)
  and [仕訳インポート（UTF-8）.csv](https://support.freee.co.jp/hc/ja/article_attachments/57286347669785);
  [インボイス制度導入後の記帳について](https://support.freee.co.jp/hc/ja/articles/23502084589593)
  (updated 17 July 2026), [税区分の種類と選び方について](https://support.freee.co.jp/hc/ja/articles/202848290)
  (updated 17 October 2026), [インボイス制度における特例](https://support.freee.co.jp/hc/ja/articles/23502817060633)
  (updated 20 October 2026).
- Money Forward: [「仕訳帳」をインポートする](https://biz.moneyforward.com/support/account/guide/import-books/ib01.html)
  (updated 9 July 2026), [税区分の一覧](https://biz.moneyforward.com/support/account/faq/service/s15.html)
  (updated 17 August 2023), [仕訳の「インボイス」欄について](https://biz.moneyforward.com/support/account/faq/invoice-faq/invoice03.html)
  (updated 9 July 2026), [インボイス制度に関するよくある質問 (クラウド経費)](https://biz.moneyforward.com/support/expense/faq/service/s06.html)
  (updated 16 October 2026), [「freeeの仕訳インポート」機能の使い方](https://biz.moneyforward.com/support/account/guide/date02/da05.html)
  (updated 7 April 2025), and the Plus guide
  [「インポート」画面の使い方](https://biz.moneyforward.com/support/ac-plus/guide/journal2/import2.html).
- Yayoi: [仕訳データの項目と記述形式](https://support.yayoi-kk.co.jp/subcontents.html?page_id=18545),
  [インポートできるデータの種類と記述形式](https://support.yayoi-kk.co.jp/subcontents.html?page_id=18586),
  [インポートデータの記述形式 (オンライン)](https://support.yayoi-kk.co.jp/subcontents.html?page_id=27184),
  [インポートする際の制限事項 (オンライン)](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=27254),
  [課税方式別税区分・税計算区分一覧](https://support.yayoi-kk.co.jp/subcontents.html?page_id=18111),
  [インポートデータの税区分 (オンライン)](https://support.yayoi-kk.co.jp/subcontents.html?page_id=27165),
  [インボイス少額特例とは](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=27853),
  [the import error FAQ](https://support.yayoi-kk.co.jp/subcontents.html?page_id=31478).
