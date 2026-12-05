# Data contract: what the app expects from anything that writes money rows

This app was built as the phone face of a larger personal finance system. In
that system a separate back office (called "the console" or "the finance back
office" in code comments) imported card and bank statements, held the budget
editor, and handled the business side for the accountant. This kit ships the
phone app and the full database. The importers and the back office are yours to
build; this file is the contract they must keep so the app's matching, budgets
and charts keep working. Every rule below is enforced or relied on in the code
named next to it, so read that code when in doubt: the code wins over this file.

## Money and dates

- Every amount is an integer in agorot (₪12.50 = 1250). Expenses are positive
  numbers with `direction = 'expense'`; refunds are rows with `direction = 'income'`.
- `occurred_at` is the date of the purchase (not the billing date), `YYYY-MM-DD`,
  Israel time.
- `vat_amount` is 0 for every expense (the check constraint only allows VAT on
  business income). Leave `amount_net` null or equal to `amount_gross`.

## Who wrote a row: `source` and `content_fingerprint`

| writer | source | content_fingerprint |
|---|---|---|
| the phone app | `manual` | `phone:<card\|bit\|cash\|other>:<uuid>` (optional `:nolink` suffix) |
| cash remainder rows the app derives | `manual` | `cashrest:<bank row id>` |
| your card importer | `card_scan` | `card:<stable hash of the charge>` |
| your bank importer | `bank_import` | `bank:<stable hash of the line>` |
| an email receipt importer (optional) | `gmail_scan` | `mail:<message id>:<n>` |

Never write a `manual` row whose fingerprint starts with `phone:` or `cashrest:`
from anywhere but the app: every app action refuses rows without its own marker,
and the cash planner owns `cashrest:` rows.

Importers must be idempotent. Re-running an import must never insert a line
twice. `content_fingerprint` is the one unique key in the table, so always
fill it, with the prefix above. The ready Isracard importer uses `card:` + sha256
of `card label|Israel-time purchase date|amount in agorot|merchant`, with `|2`,
`|3` appended for identical charges on the same day, and keeps the card
company's own charge id in `card_txn_id`. Any other card importer should use the
same key, so a charge downloaded twice is still one row. Insert with:
`supabase.from("transactions").upsert(rows, { onConflict: "content_fingerprint", ignoreDuplicates: true })`.
If an insert still fails, report which line and why, and insert nothing from
that file, so the owner never gets half an import.

## Card importer (`card_scan`)

For Isracard the importer is ready in `card-import/` (CLAUDE.md, B2). It skips
refunds and counts them rather than booking them as income, and keys each charge
by card, Israel-time purchase date, amount and merchant, with |2, |3 for
identical charges on the same day.

One row per charge: `scope` (personal unless it is a business card), `direction
= 'expense'`, `vendor` = the merchant name as the statement prints it,
`occurred_at` = purchase date, `amount_gross` in agorot.

- Installments: one row per monthly payment, with `description` like
  `תשלום 3 מתוך 6` (src/lib/recurring.ts reads `תשלום N מתוך M`).
- Bit through the card: the vendor text contains `BIT` or `ביט` (for example
  `העברה בBIT`). That is how a phone "Bit" entry finds its charge.
- Category: before inserting, look up `vendor_memory` by
  `normalizeVendor(vendor)` (src/lib/sort.ts) and copy `category` (and for
  business rows `recognized_pct`). No memory = leave `category` null; the app's
  /sort screen asks the owner once and writes the memory for next time.
- Review: personal rows can be `confirmed`. Business rows should be
  `needs_review` until someone confirms the category, the recognized % and the
  allocation number.

How the phone app pairs with it (src/lib/expenses.ts, `planAutoLinks`): a phone
card or Bit entry links to a free `card_scan` row with the identical amount,
dated 3 days before to 10 days after the entry, when exactly one candidate
exists on each side. The phone row then gets `duplicate_of = <card row id>` and
stops counting; the owner's labels are copied onto the card row. Ambiguous pairs,
or an entry with no charge after 12 days, are shown to the owner. So: do not
round amounts, do not merge charges, and do not shift dates.

## Bank importer (`bank_import`)

One row per account line that is money going out (`direction = 'expense'`) or
in (`income`). Personal by default.

- ATM withdrawals must keep the bank's text in `vendor` or `description`, and
  that text must match `ATM_RE` in src/lib/cash.ts (`משיכה מבנקט`, `משיכת מזומן`
  or `כספומט`). Add your bank's wording to that regex if it differs. The app
  treats each withdrawal as a pool that cash reported from the phone is taken
  from, so cash never counts twice.
- A Bit transfer that left the bank directly: vendor contains `ביט` or `BIT`.
  Phone Bit entries can pair with it. A card payment line (the monthly card
  bill) must NOT be imported as an expense, or every card charge counts twice.
  Skip those lines in the importer, and list the wording you skip in its code.
- Salary and other income: `direction = 'income'` with a category whose name
  contains `הכנסה` or `משכורת` (src/lib/expenses.ts, `isExpenseCategory`).

## What counts in totals

A row counts when `duplicate_of is null`. The month card (src/lib/month.ts)
sums personal expenses for the month from every source and compares them with
`budgets`: once any line has `saved_limit_agorot`, those saved values are the
plan and an unsaved line counts 0; when nothing was ever saved, the draft
`monthly_limit_agorot` is used.

## Months sent to the accountant

`cpa_packages` holds one row per month (`period = 'YYYY-MM'`). Once a package is
`sent`, every transaction linked to it is read-only by trigger. The app reads
this and refuses edits there. A back office that builds the monthly package sets
`cpa_package_id` on the month's business rows, then flips the package to `sent`.
To amend a sent month on purpose, run the change inside a transaction that first
does `select set_config('app.cpa_amend', 'on', true)`.
