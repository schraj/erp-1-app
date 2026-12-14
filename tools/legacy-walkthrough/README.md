# Walkthrough data for the legacy application

`create-walkthrough-data.mjs` prepares a running copy of the legacy application (webERP) for the walkthroughs of
the domain briefing (`docs/domain-briefing.md`, sections 0 and 2). It drives legacy's own pages in a headless browser, signed
in as the seeded user `admin`, and creates:

| What | Values |
|---|---|
| Six accounts, one per role walked through | `erp-1-wt-sales` (role "Inquiries/Order Entry"), `erp-1-wt-customer` (role "Customer Log On Only", customer CUST008, branch MAIN), `erp-1-wt-arclerk` ("AR Clerk"), `erp-1-wt-accounts` ("Accountant"), `erp-1-wt-stock` ("Manufac/Stock Admin"), `erp-1-wt-salesrep` ("Inquiries/Order Entry", salesperson WT1). Each has default location Main Warehouse and the password you choose. |
| A salesperson, with one customer and branch | salesperson `WT1` "erp-1-wt-salesperson"; customer `ERP1WTF` "erp-1-wt-customer of WT1", branch `MAIN` "erp-1-wt-branch of WT1" (California tax, Main Warehouse) |
| A prepared order, dispatched and invoiced in full | customer CUST008 Great Holdings Company, branch Headquarters, customer reference `erp-1-wt-prepared`: 2 × ELEC-0001 and 3 × OFFC-0001 |
| An open order of the salesperson's customer | customer reference `erp-1-wt-rep-order`: 1 × ELEC-0001, not invoiced |

Why a new salesperson: legacy's user page cannot link an account to any of the seeded salespeople. Their codes
have four characters (SLS1 to SLS4), the account record keeps three, and the database refuses the account
without a message on the page. Legacy's own salesperson page allows only three characters, so `WT1` is created
there.

Each account created through legacy's user page is also given access to every general-ledger account (about 259
rows per account); that is what legacy's page does.

## Run it

Needs Node.js 20 or later. From this directory:

```sh
npm ci
npx playwright install chromium
read -s WALKTHROUGH_PASSWORD; export WALKTHROUGH_PASSWORD
node create-walkthrough-data.mjs
unset WALKTHROUGH_PASSWORD
```

`read -s` reads the password without showing it and keeps it out of your shell history. Type it and press Return
(there is no prompt).

| Setting | Meaning |
|---|---|
| `WALKTHROUGH_PASSWORD` | Required. The password of all six accounts: 8 to 20 characters (legacy's form takes at most 20), not containing a user id, not starting or ending with a space. The script never writes, prints or logs it. |
| `LEGACY_URL` | The legacy application, on `127.0.0.1`. Default `http://127.0.0.1:18490`. |
| `LEGACY_ADMIN_PASSWORD` | The seeded `admin` password, if it is not the seed's `weberp-admin1`. |

Run it on a freshly reset copy. Run again, it reports "already exists" for each thing that is there and creates
only what is missing; at the end it signs in once as each account. An account created earlier with another
password cannot sign in: the script says so, and the cure is to reset the legacy copy and run the script again.

The browser it starts reaches only `127.0.0.1` (`LEGACY_URL` must point there): every other host is refused,
and the script fails if a legacy page tried to reach one.
