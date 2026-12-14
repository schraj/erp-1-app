# Quality requirements (build scope and its foundation)

True at legacy commit `406fef8` of `schraj/weberp-legacy`, written 2026-12-14 (stage 3.3).

What legacy guarantees in the slice that is not a user action (limits, what is kept, behaviour under failure,
concurrency), plus the brief's floor items and the owner's QuickBooks items. Some requirements were split where
their parts get different classes; the pieces (`QR-05/1a`, `QR-05/1b`, …) and their classes are rows of
`docs/criteria-classes.tsv`. The test named under each is the test that will hold it; a requirement whose test
does not exist at the end of the run is reported as not met.

Legacy code at `schraj/weberp-legacy@406fef8`. Each requirement says what holds, how it was observed (code
reference, the running legacy application, or the brief), and the test that will hold it in the new
application. Classes are given in `docs/criteria-classes.tsv` (stage 3.4); only `required` rows bind the new
application to legacy. "Brief" means the run brief's floor, constraints or the owner's known items; those rows
are decided and are listed in `docs/differences.md` as `approved-change` where a user can see them.

## Data integrity and failure

- **QR-01 An invoice is all or nothing.** Everything one invoice writes (receivables transaction and its taxes,
  stock movements, location stock, ledger rows, order-line invoiced quantities, order completion, sales
  analysis) is written together or not at all; a failure leaves no partial invoice.
  Observed: `ConfirmDispatch_Invoice.php:773` `DB_Txn_Begin()` … `:1717` `DB_Txn_Commit()`; `DB_query` rolls
  back and exits on any error (`includes/ConnectDB_mysqli.php:68-93`). Test: integration test that makes the
  n-th write fail and finds no row of that invoice in any table.
  In legacy the rounding correction of the ledger rows (`EnsureGLEntriesBalance`,
  `includes/SQL_CommonFunctions.php:345-372`) runs after the commit (`ConfirmDispatch_Invoice.php:1717-1718`),
  so it is outside the invoice's transaction; the new application writes it inside (S-04.05.07, bug B-88).
- **QR-02 Placing an order is all or nothing.** The order header, its lines (and any work orders raised for
  it) are written together or not at all. Observed: `DeliveryDetails.php:336-541` (new order),
  `:610-748` (changed order). Test: integration test as QR-01.
- **QR-03 The ledger balances.** Every invoice's ledger rows sum to zero to the cent, and the receivables,
  stock and tax rows agree with the invoice's stored totals. Observed: `EnsureGLEntriesBalance`
  (`includes/SQL_CommonFunctions.php:345-372`, called after the commit at `ConfirmDispatch_Invoice.php:1718`), and the worked invoice in
  `knowledge/features/invoice-postings.md`. Test: unit test of the posting rules; parity read of `gltrans`.
- **QR-04 Amounts agree to the cent.** Stored invoice totals and tax totals are rounded to the currency's
  decimal places; every amount a page shows or a table stores in the slice agrees with legacy's to the cent.
  Observed: `ConfirmDispatch_Invoice.php:769-770`; amounts are PHP floats in `double` columns
  (`knowledge/cross-cutting/conventions.md`, Numbers). Test: parity data comparison with a cent tolerance of 0.
- **QR-05 A stale dispatch is refused.** If an order's lines changed or were invoiced after a person opened
  it for dispatch, processing the invoice is refused, nothing is written, and the person is told to select the
  order again. Observed: `ConfirmDispatch_Invoice.php:711-757`. Test: parity spec with two sessions;
  integration test for two submissions at once (legacy's check is outside its transaction, so a true race is
  not refused there; see the class row).
- **QR-06 Transaction numbers.** Orders and invoices are numbered from one sequence per transaction type,
  incrementing by one, shared by all users; two transactions never get the same number. Observed:
  `includes/SQL_CommonFunctions.php:5-27` (`systypes`). Test: integration test with concurrent invoices;
  parity read of numbers. A failed invoice consumes its number in legacy (`ConfirmDispatch_Invoice.php:766`
  before `:773`; probe P3, `knowledge/records/probe-p2-high-bugs-live.md`).
- **QR-07 Two orders in two browser tabs do not mix.** One person can have more than one order in progress at
  once without lines of one reaching the other. Observed: the `identifier` key of the session cart
  (`knowledge/cross-cutting/conventions.md`, Shape). Test: E2E with two tabs.
  Under legacy's fixed clock every new order gets the same identifier, so two tabs started at the same moment
  share one order (S-02.01.10, bug B-146); legacy therefore cannot show this, and it is held by a test of the
  new application only.
- **QR-08 A database failure stops the request.** On a database error the request ends, the work in its
  transaction is rolled back and the person sees an error. Observed: `includes/ConnectDB_mysqli.php:68-93`
  (legacy also prints the database's error text, `:76`). Test: integration test with the database stopped.

## Records kept

- **QR-09 Audit trail.** Every change to stored data in the slice is recorded with the user and the time,
  and kept for the number of months the organization set (seed `MonthsAuditTrail=1`; never purged while
  `DB_Maintenance=0`). Observed: `includes/ConnectDB_mysqli.php:100-111`, `includes/MiscFunctions.php:960-981`,
  `includes/LoginFunctions.php:163-182`. Test: integration test that an invoice writes audit rows naming the
  user.
- **QR-10 Dates and periods.** Every posting carries the accounting period of its date; a date before the
  organization's "prohibit postings before" date is posted to that date's period; a period that does not exist
  yet is created. Observed: `includes/DateFunctions.php:1284-1391`. Test: unit test of the period rule; parity
  read of `gltrans.periodno`.

## Access

- **QR-11 Every request is checked.** Each page and each API call checks the person's permission on every
  request, reads and writes alike. Observed: `includes/session.php:325-349`. Test: integration test over every
  API route with a user lacking the permission.
- **QR-12 Forged form submissions are refused.** A write that did not come from the application's own page in
  the person's session is refused. Observed: `FormID` check, `includes/session.php:371-380`. Test: integration
  test posting without the anti-forgery token.
- **QR-13 Failed sign-ins lock the account.** After the number of failed attempts the organization set (5 in
  legacy), the account is blocked until an administrator clears it. Observed:
  `includes/LoginFunctions.php:31,253-258`. Test: integration test of the count and the block.
- **QR-14 An idle session ends.** A signed-in page left idle for the user's timeout (`www_users.timeout`,
  minutes; seed `admin` 10) signs out by itself; on the server the session is kept for one hour
  (`$SessionLifeTime` 3600) after the last request whatever the user's timeout, and a request within that hour
  is served. Observed: `includes/session.php:70-74`, `includes/LoginFunctions.php:104`; story S-01.01.07 (read
  on the running application in stage 3.2). Test: integration test with the injected clock.

## Floor (brief)

- **QR-15 Repeated attempts are limited** on sign-in and password change (the slice has no account creation
  or password reset). Test: integration test that the n+1-th attempt within the window is refused.
- **QR-16 Mail is sent over an encrypted, authenticated connection** where the relay offers one. Test:
  integration test against a relay that offers STARTTLS and authentication.
- **QR-17 Safe defaults.** Test-only routes are off unless switched on; no link is built from a request's
  `Host` header. Test: integration test that the test routes return 404 by default; test that a forged `Host`
  does not reach any link or mail.
- **QR-18 The reference-data script creates no test accounts.** Test: test that runs the script on an empty
  database and finds no user.
- **QR-19 Security headers.** Every response carries a content security policy, refuses framing and disables
  content sniffing. Test: integration test over the routes.
- **QR-20 Health.** The application reports unhealthy when it cannot reach its database or its mail relay.
  Test: integration test with each stopped.
- **QR-21 Accessibility.** Every page of the build scope passes the automated WCAG 2.1 AA scan, and every
  control can be reached and used from the keyboard. Test: `e2e/checks/accessibility.spec.ts` with
  `e2e/checks/pages.ts`; keyboard E2E per page.
- **QR-22 One clock.** Every date and time the application uses comes from one injected clock that tests and
  the comparison set. Test: lint/architecture test that no code reads the system clock; parity on the fixed
  date.
- **QR-23 No QuickBooks secret leaves the credentials file.** No QuickBooks key, token or company id is in the
  repository, a log, a test report or an issue; CI never calls QuickBooks. Test: secret scan in CI; test that
  logs redact; CI has no route to Intuit's hosts (the stand-in is the configured endpoint).
- **QR-24 Every page's assets load.** No stylesheet or image request fails. Test: E2E over every page.
- **QR-25 Old addresses.** A request to a legacy address (`/….php`) gets the documented answer (design).
  Test: integration test per build-scope legacy address.

## QuickBooks (owner's known items)

- **QR-26 Each invoice reaches QuickBooks once.** Every posted invoice is sent to QuickBooks with a searchable
  document number; a retry searches first, so no invoice is created twice and none is lost when QuickBooks or
  the network fails. Test: stand-in tests for timeout-after-write, error, and duplicate; sandbox suite on the
  build machine.
- **QR-27 QuickBooks agrees to the cent** on the invoice total, each line's net and the tax total. Test:
  stand-in contract test; sandbox suite reading the invoice back.
- **QR-28 The newest refresh token is kept.** Every refresh writes the new token back to the one credentials
  store before it is used, so no reader is left with a dead token. Test: unit test of the token store; sandbox
  suite.
- **QR-29 An invoice does not wait on QuickBooks.** Posting an invoice in the application does not fail
  because QuickBooks or the network is unavailable; an invoice not yet in QuickBooks is sent once it is
  reachable, under QR-26's rule. Observed: the owner's known items (no legacy counterpart). Test: integration
  test with the stand-in down, then up.
