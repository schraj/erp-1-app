# Domain briefing: sales order to invoice in webERP

For the owner, to be read with the legacy application open. True at legacy commit `406fef8` of
`schraj/weberp-legacy` and at requirements published on 2026-12-14 (the requirements page,
`docs/requirements.html`, is generated from `requirements/requirements.json` of this repository).

**What this is.** The run rebuilds one slice of webERP: entering a sales order, finding it, dispatching and
invoicing it, and the four pages that show the result (order details, customer account, ledger postings, stock
movements); every new invoice is also sent to QuickBooks Online. Before the design is written, this briefing
shows you what legacy does in that slice, who uses it, and the decisions that are yours.

**How to read it.** Sections 1 to 3 explain the slice and walk you through it on legacy (about 45 minutes in
all). Section 4 holds what you decide: **4.2 the owner's table**, **4.3 what users will see differently**, the
list of **legacy defects** that will be fixed (4.4), and **a blind sample** of twenty rows to mark (4.5). Section 5
lists the business questions the code cannot answer. Comment on the pull request where anything is wrong or
unclear; the briefing and the requirement it came from will be corrected.

**Where the classes are.** Every acceptance criterion has a class, and the class decides what the new
application must keep. The classes are shown in this briefing only inside sections 4.2–4.4, and in full in
`docs/criteria-classes.tsv`. To mark the blind sample (4.5) without being led, leave that file closed until
you have marked it.

## 0. Preparing the walkthroughs

The walkthroughs run on a copy of the legacy application (webERP 5.0.1) that is **already running on this
machine**, started by the agent's macOS user `agentarm`. Leave it running; you need nothing else started.

| What | Address |
|---|---|
| Legacy application | <http://127.0.0.1:18490/> (sign-in page: <http://127.0.0.1:18490/index.php>) |
| Mail catcher (mail legacy sends) | <http://127.0.0.1:18492/> |

Both answer only on this machine. The copy runs on a **fixed clock: Wednesday 9 December 2026, 10:00**. Every
page footer shows that time, and every date you see (order dates, invoice dates) is 9 December 2026.

Legacy is the one shared copy that the agents also use. While this briefing waits for your review no agent uses
it, so nothing resets it under you.

### 0.1 Reset the copy to its seed (about two seconds)

This removes everything created since the seed, including any earlier walkthrough data. In Terminal, as your own
user (it asks for your password, for `sudo`):

```sh
sudo -iu agentarm sh -c 'cd "/Volumes/Jeremy SSD/arm-workspaces/erp-1-legacy-env" && sh scripts/reset.sh'
```

It ends with `webERP reset to the seed.`

### 0.2 Create the walkthrough accounts and records

From your own clone of `schraj/erp-1-app` (any directory of yours), once:

```sh
cd tools/legacy-walkthrough
npm ci
npx playwright install chromium
```

Then choose a password for the six walkthrough accounts: 8 to 20 characters, not containing `erp-1-wt`. Type
the following lines; after the first, type the password and press Return (nothing is shown and there is no
prompt; it does not go into your shell history):

```sh
read -s WALKTHROUGH_PASSWORD; export WALKTHROUGH_PASSWORD
node create-walkthrough-data.mjs
unset WALKTHROUGH_PASSWORD
```

It takes a few seconds and ends with `Walkthrough data ready on http://127.0.0.1:18490.` What it creates
(all through legacy's own pages, signed in as the seeded `admin`) is listed in
`tools/legacy-walkthrough/README.md`:

- the accounts `erp-1-wt-sales`, `erp-1-wt-customer`, `erp-1-wt-arclerk`, `erp-1-wt-accounts`, `erp-1-wt-stock`
  and `erp-1-wt-salesrep`, all with the password you chose;
- a prepared order for Great Holdings Company (customer reference `erp-1-wt-prepared`), dispatched and invoiced,
  so that walkthroughs B to F do not depend on walkthrough A;
- a salesperson `WT1` with one customer (`ERP1WTF`) and one open order (`erp-1-wt-rep-order`), for walkthrough F.

If it says an account "cannot sign in with WALKTHROUGH_PASSWORD", the accounts were created earlier with another
password: go back to 0.1.

On a freshly reset copy the prepared order is **order 1** with **invoice 1**, and the salesperson's order is
**order 2**. The order you enter in walkthrough A will then be order 3 and its invoice invoice 2.

### 0.3 Signing in

On <http://127.0.0.1:18490/index.php>: **Company** "webERP target demo" (the only choice; it is the company `weberp`), **User name** one of the accounts above, **Password**
the one you chose, then **Login**. The seeded administrator (`admin` / `weberp-admin1`) is not used in the
walkthroughs.

- **One account per browser window.** Legacy keeps one session per browser: to change account, sign out first
  (the door icon at the top right, then confirm) or use a new private window.
- **One order at a time.** Under the fixed clock legacy gives every new order the same internal identifier, so
  two order-entry tabs open at once share one order. Enter orders in one tab.
- **If you mistype a password**, the next page may say "Security settings have not been defined for your user
  account" instead of showing the sign-in form (suspected bug B-20). Close the window, open a new private window
  and sign in again. Five wrong passwords in one browser session block the account typed in the fifth attempt
  (S-01.02.02); then reset (0.1) and create the data again (0.2).
- **Date boxes** show dates in your browser's own format. The screenshots were taken in a browser set to US
  English, so their date boxes read month/day/year (12/09/2026); the page text around them uses legacy's
  day/month/year (09/12/2026).

### 0.4 Going round again

Walkthrough A creates an order, an invoice and a quotation; walkthrough B's last step changes what the customer
account sees until it signs out. To start again from a known state, repeat 0.1 and 0.2.

When you have finished, leave the copy running; the agents use it after the briefing gate.

## 1. Who and what

### Who uses the slice, and how a person comes to hold a role

Every person signs in with a user id and password that a **system administrator** creates on legacy's user
page (*Setup → Users*). The administrator gives each user exactly **one security role**; a role is a set of
permissions ("tokens"), and every page needs one token. The roles that touch the slice:

| Role (legacy name) | Who it is | How a person gets it | What they do in the slice |
|---|---|---|---|
| **Sales and dispatch staff** ("Inquiries/Order Entry", role 1) | The person this rewrite is for | Administrator creates the user with role 1 | Enters orders and quotations, finds them, confirms dispatch and invoices them, looks at the results |
| **Customer** ("Customer Log On Only", role 7) | A customer's own buyer | Administrator creates a user with role 7 *and* ties it to one customer and branch | Enters orders for their own account only, sees their own orders and account |
| **Salesperson** (role 1 with a salesperson code) | A member of the sales team | Administrator sets the salesperson field on the user | Same work as staff, but lists and orders are limited to their own customers |
| **AR clerk** ("AR Clerk", role 5) | Receivables | Role 5 | Reads customer accounts (the invoices the staff create); credit notes and receipts are outside the slice |
| **Stock administrator** ("Manufac/Stock Admin", role 2) | Warehouse and stock | Role 2 | Reads stock movements the invoices cause |
| **Accountant** ("Accountant", role 6) | Finance | Role 6 | Reads the general-ledger postings of each invoice |
| **System administrator** ("System Administrator", role 8) | IT/administration | Role 8 (the seeded `admin`) | Creates users, unblocks locked-out users, keeps the settings; holds every permission |
| **The system itself** | — | — | Numbers documents, posts to stock, receivables and ledger, writes the audit trail, sends the lockout mail |

Suppliers (role 9) and the factory manager (who receives a mail when an order raises a work order) exist in
legacy but do nothing in the slice beyond receiving that mail.

### The main things in the system

```mermaid
erDiagram
    CUSTOMER ||--|{ BRANCH : "has"
    BRANCH ||--o{ SALES-ORDER : "is delivered"
    SALES-ORDER ||--|{ ORDER-LINE : "holds"
    ITEM ||--o{ ORDER-LINE : "is ordered on"
    ITEM ||--|{ PRICE : "has, per price list"
    SALES-ORDER ||--o{ INVOICE : "is invoiced by"
    INVOICE ||--|{ STOCK-MOVEMENT : "takes stock out by"
    INVOICE ||--|{ LEDGER-ROW : "posts"
    INVOICE ||--|{ INVOICE-TAX : "charges"
    LOCATION ||--o{ STOCK-MOVEMENT : "is where"
    TAX-GROUP ||--o{ BRANCH : "applies to"
```

- **Customer** (`debtorsmaster`): the account that is invoiced and owes the money: its currency, price list
  ("sales type"), payment terms, credit limit and credit status (some statuses stop new orders).
- **Branch** (`custbranch`): a delivery point of a customer: address, salesperson, shipper, the stock
  location it is usually served from, and its **tax group** (which taxes apply). An order is always for one
  branch of one customer.
- **Item** (`stockmaster`): what is sold, with its standard cost and the accounts its sales and cost post to
  (through its stock category). **Location** (`locations`): a warehouse; stock is held per item per location.
- **Price** (`prices`): a price per item, price list and currency, optionally per customer or branch.
- **Sales order** (`salesorders` + lines in `salesorderdetails`): what the customer asked for, the delivery
  details and the location it ships from. A **quotation** is the same record with a quotation flag.
- **Invoice** (`debtortrans`, type 10): created when an order (or part of it) is dispatched. One invoice
  posts at once to: stock (a **stock movement** per line, lowering the quantity at the location),
  receivables (the invoice on the customer's account, with its tax per tax authority), and the general ledger
  (sales, cost of sales, stock, receivables and tax rows that balance to zero).
- **Period** (`periods`): the accounting month every posting belongs to.

### The life of each main record

**Sales order.** There is no status field; the state is read from the lines.

1. *Quotation* (quotation flag on): it is listed with quotations, cannot be dispatched from the order list,
   and becomes an order when someone opens it and saves it as an order.
2. *Open* (no line invoiced): listed among outstanding orders; lines can be changed or the order cancelled.
3. *Partly invoiced*: some lines or quantities invoiced; the rest is "back ordered" (still open) — or, if the
   person chose "cancel" at dispatch, the rest is closed off.
4. *Completed*: every line is completed; the order no longer appears among outstanding orders.

**Invoice.** Written once, complete, at dispatch, and never edited; it can later be paid (receipts) or credited
(credit notes), both outside the slice. Each invoice has its own number from the invoice counter.

**User.** Active → *blocked* after five failed sign-ins (until the administrator clears the block).

## 2. Walkthroughs


Six walkthroughs, one per kind of user, on the running legacy copy. Prepare it first as
section 0 says (reset, then create the walkthrough data with a password you choose). Each step
names the page (its title as legacy shows it at the top left, and how to reach it), what to do (field labels as
the page shows them), what should appear, and the story it shows (`S-…`, see `docs/requirements.html`;
suspected bugs are `B-…`). After each page there is a screenshot of it, taken on this copy.

Walkthrough A is the work the rewrite rebuilds: entering a sales order, dispatching and invoicing it, and the
pages that show the result. Walkthroughs B to F show the other roles only as far as they touch what the staff
member submits; they use the **prepared order** the script created (order 1, invoice 1, customer Great Holdings
Company) and do not need A to have been done.

Where legacy does something unexpected, the step says what you will see and that it is how legacy behaves
today. The copy's clock stands at Wednesday 9 December 2026, 10:00: "today" is always 9 December 2026.

Figures below are those of a freshly reset copy with the walkthrough data created and nothing else done. Order
and invoice numbers are given as "the number shown" with the number they had in that state.

---

### A. Sales and dispatch staff (about 15 minutes)

Account `erp-1-wt-sales`, role "Inquiries/Order Entry", default location Main Warehouse. Customer: Victory
Products Retail (CUST007), its branch "Victory Products Retail - Branch 2", which buys at the
Government/Institutional price list and is taxed at California's 7.25 %.

#### Enter the order

1. **Sign in** (<http://127.0.0.1:18490/index.php>). Company "webERP target demo", User name `erp-1-wt-sales`,
   Password: yours. Click **Login**. (S-01.01.01)

   ![Sign-in form](briefing/img/a-01.png)

2. **Main Menu** appears, on the **Sales** tab: Transactions on the left (among them "New Sales Order or
   Quotation" and "Outstanding Sales Orders/Quotations"), Inquiries and Reports in the middle. Every tab
   (Purchases, Payables, Manufacturing, …) is listed for every role; what the role may not open is refused when
   the page is opened. "Standard Reports and Forms: There are no reports to show!" appears on every tab (B-11).
   (S-01.01.10, S-01.04.01, S-01.04.02)

   ![Main menu, Sales tab](briefing/img/a-02.png)

3. Click **New Sales Order or Quotation**. Page **Select Order Items**, "Enter an Order or Quotation : Search for
   the Customer Branch." In **Part of the Customer Branch Name** type `Victory Products` and click **Search
   Now**. Two branches of Victory Products Retail are listed (Branch 2 and Headquarters); each branch is a
   button. (Typing only `Victory` would list ten branches of five "Victory" customers.) An order is placed
   against a customer *branch*, not a customer. (S-02.01.01)

   ![Branches found](briefing/img/a-03.png)

4. Click the button **Victory Products Retail - Branch 2**. The order page shows "Order for customer : CUST007
   Customer Name: Victory Products Retail", Deliver To "Victory Products Retail - Branch 2", From Location
   "Main Warehouse", Sales Type/Price List "Government/Institutional", Terms "Net 30 Days". A yellow box
   "WARNING Report : Limited receiving hours" is the branch's special instructions; the delivery details page
   repeats them as a blue "INFORMATION Message". Below is the item search. (S-02.01.02, S-02.01.07, S-02.01.08)

   ![Order for Victory Products Retail, item search](briefing/img/a-04.png)

5. In **Enter partial Description** type `Commercial Pasta` and click **Search Now**. A list of items appears
   with **On Hand**, **On Demand**, **On Order** and **Available** (Commercial Pasta FOOD-0002: 900 on hand,
   900 available, counted over all warehouses). In the **Quantity** box of the row **FOOD-0002** type `5`.
   (S-02.02.01, S-02.02.02)

   ![Items found, quantity typed](briefing/img/a-05.png)

6. Click **Add to Sales Order** (below the list). The line appears above: FOOD-0002, Commercial Pasta,
   quantity 5, QOH 900, box, **Price 697.05**, Total **3,485.27**, "TOTAL Excl Tax/Freight 3,485.27". The price
   comes from the customer's price list. A user of this role cannot change the price (no price box is shown).
   (S-02.02.03, S-02.03.01, S-02.03.02, S-02.02.13)

   ![Line added](briefing/img/a-06.png)

7. Click **Use Quick Entry** (in the item-search row, beside **Search Now**). A grid of Part Code / Quantity / Due Date rows appears. In the first
   row type Part Code `OFFC-0180` and Quantity `4`. (S-02.02.04)

   ![Quick entry](briefing/img/a-07.png)

8. Click **Quick Entry** below the grid. Premium Paper is added: quantity 4, **Price 136.83**, Total 547.33.
   The pasta line now reads 3,485.25 and **TOTAL Excl Tax/Freight 4,032.58**. The first total (3,485.27) was
   worked from the unrounded list price (697.0538 × 5); from here on the page shows totals worked differently,
   and the next page shows 547.32 and 4,032.57: the order-entry page and the delivery page can differ by a cent
   or two. That is how legacy behaves today. (S-02.03.03, S-02.03.09)

   ![Two lines and the total](briefing/img/a-08.png)

9. Click **Enter Delivery Details and Confirm Order**. Page **Order Delivery Details**: an Order Summary (5 ×
   697.05 = 3,485.25; 4 × 136.83 = 547.32; TOTAL Excl Tax/Freight **4,032.57**) and the delivery form, filled
   from the branch: Deliver To "Victory Products Retail - Branch 2", Deliver from the warehouse at "Main
   Warehouse" (the only warehouse this account may dispatch from), Estimated Delivery Date, Quote Date and
   Confirmed Order Date all 9 December 2026, the branch's address in Tulsa, OK, phone and e-mail, Sales person
   "Mary Marketing", Charge Freight Cost ex tax 0, Freight/Shipper Method "USPS Priority", Quotation Only "No".
   **Country** is empty although the branch has a country: legacy does not match the seed's "USA" to its list
   (B-30). (S-02.05.01, S-02.05.02, S-02.05.03, S-02.05.04, S-02.05.05)

   ![Delivery details as opened](briefing/img/a-09.png)

10. Type **Customer Reference** `erp-1-wt-walk-a`. Set **Estimated Delivery Date** to 14 December 2026 (in the
    date box, in your browser's date format). Leave **Deliver from the warehouse at** on Main Warehouse.
    (S-02.05.04, S-02.05.05)

    ![Delivery details filled](briefing/img/a-10.png)

11. Click **Place Order**. A green box: "SUCCESS Report : Order Number **3** has been entered" (the number
    shown), with links to print a packing slip, "Confirm Dispatch and Produce Invoice" and "Add Another Sales
    Order". Write the order number down. (S-02.05.11, S-02.05.12, S-02.05.13)

    ![Order placed](briefing/img/a-11.png)

#### Find the order

12. Go to the Main Menu (house icon at the top), **Sales** tab, **Outstanding Sales Orders/Quotations**. Page
    **Search Outstanding Sales Orders**. The search form opens already filled: From Stock Location "Main
    Warehouse" (the account's location), Search in "Orders Only", and **Due Date From/To and Order Date From/To
    all set to today**. The list under the form shows outstanding orders whose order date is today *and* which
    have a line due today: order 2 (the salesperson's prepared order) and your order 3, with Customer, Branch,
    Cust Order # (`erp-1-wt-walk-a`), Order Date 09/12/2026 and Req Del Date 14/12/2026. Your order is listed
    only because its pasta line is due today (that line kept the date it had when it was added; the paper line
    took 14 December). An order entered on an earlier day, or with no line due today, is not in this list until
    you change those dates; that is how legacy behaves today (B-54, B-55). **Order Total** shows dashes and the
    footer total 0.00: this role may not see order values. (S-03.01.01, S-03.01.02, S-03.01.08)

    ![Outstanding orders as the page opens](briefing/img/a-12.png)

13. Click **Search** without changing anything: the same list. Each row offers Modify (the order number),
    Acknowledge, Pick, **Invoice**, Print and Labels. (S-03.01.09)

    ![Outstanding orders after Search](briefing/img/a-13.png)

14. Open the order's details. Legacy reaches them from the Sales Order Inquiry; the quickest way is to type the
    address `http://127.0.0.1:18490/OrderDetails.php?OrderNumber=3` (your order number). Page **Reviewing Sales
    Order Number 3**: header (customer CUST007, Customer Reference erp-1-wt-walk-a, Ordered On 09/12/2026,
    Requested Delivery 14/12/2026, Deliver From Location MAIN, the delivery address, Freight Cost 0, Comments
    and Invoices empty) and lines (Quantity 5 and 4, Qty Del 0 and 0, due dates 09/12/2026 and 14/12/2026,
    TOTAL Excl Tax/Freight 4,032.57). (S-03.02.02, S-03.02.04)

    ![Order details before invoicing](briefing/img/a-14.png)

#### Dispatch part of it and invoice

15. Back on **Outstanding Sales Orders/Quotations** (step 12), click **Invoice** in your order's row. Page
    **Confirm Dispatches and Invoice An Order**. Each line shows Ordered, Already Sent (0), **This Dispatch**
    (filled with the full balance: 5 and 4), Price, Discount 0.00 %, Total Excl Tax, Tax Authority "California
    Sales Tax", **Tax % 7.25**, Tax Amount and Total Incl Tax. Invoice Totals: **4,032.57** excl. tax,
    **292.36** tax, **4,324.93** incl. tax. Under Invoice Details: Date On Invoice 9 December 2026, Consignment
    Note Ref empty, No Of Packages 1, **Action For Balance** "Automatically put balance on back order", Invoice
    Text and Internal Comments. (S-04.01.01, S-04.01.02, S-04.01.04, S-04.01.05, S-04.01.08, S-04.01.10,
    S-04.01.11)

    ![Confirm dispatch as opened](briefing/img/a-15.png)

16. In **This Dispatch** of the Premium Paper line, replace 4 with `2`. Leave Action For Balance on "Automatically
    put balance on back order". Click **Update**. The paper line now reads 273.66 + 19.84 tax = 293.50; Invoice
    Totals **3,758.91** excl. tax, **272.52** tax, **4,031.43** incl. tax. (Changing Date On Invoice would have no
    effect: the date picked in the box is discarded and 9 December 2026 is used, without a message; that is how
    legacy behaves today, B-15, S-04.02.05.) (S-04.02.01, S-04.02.04)

    ![After Update: 2 of 4 boxes of paper](briefing/img/a-16.png)

17. Click **Process Invoice**. A green box: "SUCCESS Report : Invoice number **2** processed" (the number
    shown). The table is shown again with This Dispatch 5 and 2, and links "Print this invoice (Landscape)",
    "Select another order for invoicing" and "Sales Order Entry". In one step the invoice has been recorded
    against the customer's account, the stock has left Main Warehouse, the general ledger has been posted, and
    the 2 boxes of paper not sent stay on the order as a back order. (S-04.02.10, S-04.03.01, S-04.03.02,
    S-04.04.01, S-04.05.06, S-04.06.04)

    ![Invoice processed](briefing/img/a-17.png)

#### See the result

18. Open the order details again (`…/OrderDetails.php?OrderNumber=3`). **Qty Del** is now 5 and 2 (quantities
    still 5 and 4); both lines' date reads 09/12/2026 (the date of the last delivery); **Comments** "Inv 2" and
    **Invoices** "2". The invoice list is read from that comment text (B-71). (S-03.02.03, S-04.06.01,
    S-04.06.02)

    ![Order details after invoicing](briefing/img/a-18.png)

19. Main Menu, tab **Receivables**. For this role it offers "Select Order to Invoice", the inquiries (among them
    "Customer Transaction Inquiries") and, under Maintenance, "Select Customer". (S-01.04.02)

    ![Receivables tab](briefing/img/a-19.png)

20. Click **Select Customer**. Page **Search Customers**. In **OR Enter a partial Code** type `CUST007` and click
    **Search Now**. Two rows, one per branch: "CUST007 BR2" and "CUST007 MAIN" (buttons). (S-05.01.01)

    ![Customers found](briefing/img/a-20.png)

21. Click **CUST007 BR2**. "Customer : CUST007 - Victory Products Retail - 555-9182 has been selected" and a menu
    of what to do with this customer. A red box "ERROR Report : You must first setup the geocode parameters
    here" appears and the customer's details below the menu are not shown; on this copy that happens for every
    customer (S-05.01.05). (S-05.01.04)

    ![Customer selected](briefing/img/a-21.png)

22. Click **Customer Transaction Inquiries** (first link under Customer Inquiries). Page **Customer Inquiry**:
    "Customer: CUST007 - Victory Products Retail", Terms "Net 30 Days", Credit Limit 95,710, Credit Status "No
    hold" and the words **ACCOUNT ON HOLD** (every seeded customer shows it, S-05.02.04). Aged balance: Total
    Balance **4,031.43**, Current 4,031.43, nothing overdue. One transaction: **Sales Invoice 2**, 09/12/2026,
    branch BR2, Reference erp-1-wt-walk-a, Order 3, Total 4,031.43, Allocated 0.00, Balance 4,031.43, with
    links HTML, PDF and Email. There is no "GL Entries" link: this role may not see ledger postings.
    (S-05.02.01, S-05.02.04, S-05.02.05, S-05.02.09, S-05.02.10)

    ![Customer account inquiry](briefing/img/a-22.png)

23. The ledger postings of the invoice are on the GL transaction inquiry, which this role may not open. To see
    the refusal, type `http://127.0.0.1:18490/GLTransInquiry.php?TypeID=10&TransNo=2` (your invoice number at
    the end). Page "Security Permissions Problem": "The security settings on your account do not permit you to
    access this function". Walkthrough D shows the postings as the accountant. (S-01.03.01, S-01.03.02)

    ![GL inquiry refused to this role](briefing/img/a-23.png)

24. Main Menu, tab **Inventory**. Under Inquiries and Reports: "Inventory Item Movements", "Inventory Item
    Status", … (S-01.04.02)

    ![Inventory tab](briefing/img/a-24.png)

25. Click **Inventory Item Movements**. Page **Stock Movements**: Stock Code (empty), From Stock Location (Main
    Warehouse, the only location this account may view), Show Movements between 9 September and 9 December
    2026. (S-05.04.01, S-05.04.02)

    ![Stock movements as the page opens](briefing/img/a-25.png)

26. Type Stock Code `OFFC-0180` and click **Show Stock Movements**. One row: **Sales Invoice 2**, 09/12/2026,
    User ID erp-1-wt-sales, Customer CUST007, Branch "BR2 - Victory Products Retail - Branch 2", **Quantity
    -2**, Reference 3 (the order), Price 136.83, Discount "0.00%%" (the doubled % sign is how legacy shows it
    today), **New Qty 101** (103 before). (S-05.04.03, S-05.04.04, S-05.04.06)

    ![Stock movements of OFFC-0180](briefing/img/a-26.png)

#### A quotation is not offered for invoicing

27. Main Menu, **Sales** tab, **New Sales Order or Quotation**. Search `Victory Products` and choose **Victory
    Products Retail - Branch 2** as in steps 3 and 4. Click **Use Quick Entry**, type Part Code `FOOD-0002`,
    Quantity `1`, click **Quick Entry** below the grid, then **Enter Delivery Details and Confirm Order**. Type
    Customer Reference `erp-1-wt-walk-a-quote` and set **Quotation Only** to **Yes**. (S-02.08.01)

    ![Delivery details of a quotation](briefing/img/a-27.png)

28. Click **Place Order**. "SUCCESS Report : Quotation Number **4** has been entered" (the number shown), with
    links to print the quotation. A quotation reserves no stock. (S-02.08.01, S-02.08.02)

    ![Quotation placed](briefing/img/a-28.png)

29. **Outstanding Sales Orders/Quotations**, click **Search**. With the dates as the page fills them in, only
    order 2 is listed: your order 3 has dropped out, because its remaining line (the 2 boxes on back order) is
    due on 14 December, outside "today to today" (B-54). (S-03.01.02)

    ![Orders Only, dates as filled in](briefing/img/a-29.png)

30. Set **Due Date From** to 1 December 2026 and **Due Date To** to 31 December 2026 (leave Order Date From/To on
    today; do not empty a date box: an empty box gives "The date does not appear to be in a valid format" and no
    list, S-03.01.02). Click **Search**. Orders 2 and 3 are listed, each with an **Invoice** link; the quotation
    is not there. (S-03.01.02, S-03.01.03)

    ![Orders Only with a wider due-date range](briefing/img/a-30.png)

31. Change **Search in** to **Quotations Only** (due dates as in step 30) and click **Search**. Quotation 4 is
    listed, with Modify and "Print Quote" (Landscape, Portrait) but **no Invoice link**: a quotation cannot be
    dispatched or invoiced until it is turned into an order. (S-03.01.03, S-03.01.10, S-02.08.03)

    ![Quotations Only](briefing/img/a-31.png)

---

### B. Customer login (about 5 minutes)

Account `erp-1-wt-customer`, role "Customer Log On Only", tied to customer CUST008 Great Holdings Company,
branch MAIN (Headquarters). Its order is the prepared order 1 (`erp-1-wt-prepared`: 2 × ELEC-0001 Digital
Adapter at 866.92 and 3 × OFFC-0001 Heavy-Duty Desk at 62.21), invoiced in full as invoice 1.

1. Sign out of any other account (or use a new private window). Sign in as `erp-1-wt-customer`. The **Main
   Menu** shows no tabs, only "Menu Options": **Account Status**, **Place An Order**, **Order Status**.
   (S-01.03.06)

   ![Customer menu](briefing/img/b-01.png)

2. Click **Order Status**. Page **Search All Sales Orders**, "For customer: CUST008". The search is fixed to the
   login's own customer. (S-03.03.01, S-03.03.07)

   ![Order inquiry for the own customer](briefing/img/b-02.png)

3. Click **Search Orders**. As the customer has exactly one order, legacy goes straight to its details: page
   **Reviewing Sales Order Number 1**, Customer Reference erp-1-wt-prepared, Deliver To "Great Holdings Company -
   Headquarters" (Arlington, TX), Comments "Inv 1", Invoices "1"; lines ELEC-0001 Digital Adapter 2 × 866.92 =
   1,733.84 (Qty Del 2) and OFFC-0001 Heavy-Duty Desk 3 × 62.21 = 186.63 (Qty Del 3); TOTAL Excl Tax/Freight
   **1,920.47**. (S-03.02.01, S-03.02.02, S-03.02.04)

   ![The customer's own order](briefing/img/b-03.png)

4. Main Menu (house icon), **Account Status**. Page **Customer Inquiry** for CUST008 - Great Holdings Company:
   Terms "Net 60 Days", Credit Limit 141,201, Credit Status "No hold", ACCOUNT ON HOLD (as for every seeded
   customer, S-05.02.04), Total Balance **2,059.70** (1,920.47 + 139.23 tax at 7.25 %), one transaction
   **Sales Invoice 1**, Reference erp-1-wt-prepared, Order 1, Total 2,059.70. (S-05.02.03, S-05.02.05,
   S-05.02.09)

   ![The customer's account](briefing/img/b-04.png)

5. Type the address `http://127.0.0.1:18490/OrderDetails.php?OrderNumber=2` (order 2 belongs to another
   customer). A red box: "ERROR Report : Your customer login will only allow you to view your own purchase
   orders", and nothing of the order. (S-03.02.01)

   ![Another customer's order refused](briefing/img/b-05.png)

6. Do this step last, and sign out afterwards. Type the address
   `http://127.0.0.1:18490/CustomerInquiry.php?CustomerID=CUST007`. The account of **another customer**, Victory
   Products Retail, is shown: the account inquiry does not check that the customer in the address is the
   login's own. If walkthrough A was done, its invoice 2 (4,031.43) is listed; otherwise the account is empty.
   From then on, until it signs out, this login acts for CUST007 on the other pages too. That is how legacy
   behaves today. (S-05.02.03)

   ![Another customer's account, reached by changing the address](briefing/img/b-06.png)

---

### C. AR clerk (about 4 minutes)

Account `erp-1-wt-arclerk`, role "AR Clerk". The receivables clerk deals with what the invoice leaves on the
customer's account: receipts, credit notes and allocations, none of which the rewrite builds. Here only the
account inquiry, where the staff member's invoice lands.

1. Sign in as `erp-1-wt-arclerk`. The **Main Menu** opens on the Sales tab, with much the same entries as for
   the sales staff (this role may also enter and invoice orders). (S-01.04.01)

   ![AR clerk main menu](briefing/img/c-01.png)

2. Tab **Receivables**. Besides "Select Order to Invoice" this role has **Create A Credit Note**, **Enter
   Receipts** and **Allocate Receipts or Credit Notes**. (S-01.04.02)

   ![Receivables tab of the AR clerk](briefing/img/c-02.png)

3. **Select Customer**, **OR Enter a partial Code** `CUST008`, **Search Now**: two rows, "CUST008 BR2" and
   "CUST008 MAIN". (S-05.01.01)

   ![Customers found](briefing/img/c-03.png)

4. Click **CUST008 MAIN**: "Customer : CUST008 - Great Holdings Company - 555-5723 has been selected", with the
   geocode error box as in A step 21. (S-05.01.04)

   ![Customer selected](briefing/img/c-04.png)

5. Click **Customer Transaction Inquiries**. The account as in B step 4: Total Balance **2,059.70**, **Sales
   Invoice 1**, erp-1-wt-prepared, Order 1, Total 2,059.70, Allocated 0.00. For this role the row also has a
   **Credit** link (credit the invoice); like the sales staff, the AR clerk has no "GL Entries" link.
   (S-05.02.01, S-05.02.09, S-05.02.10)

   ![The account, as the AR clerk sees it](briefing/img/c-05.png)

   The row's **HTML** link (the printed invoice) showed an empty page under its title when tried with this
   account on this copy; the printed invoice is not part of the rewrite.

---

### D. Accountant (about 4 minutes)

Account `erp-1-wt-accounts`, role "Accountant". The accountant reads what the invoice posted to the general
ledger.

1. Sign in as `erp-1-wt-accounts`, tab **Receivables**. (S-01.04.02)

   ![Receivables tab of the accountant](briefing/img/d-01.png)

2. **Select Customer**, partial code `CUST008`, **Search Now**, click **CUST008 MAIN**, then **Customer Transaction
   Inquiries**. The account as in B step 4, and the invoice row now also has a **GL Entries** link.
   (S-05.02.10)

   ![The account, with the GL Entries link](briefing/img/d-02.png)

3. Click **GL Entries** in the row of Sales Invoice 1. Page **General Ledger Transaction Inquiry**, "Sales
   Invoice 1", every row in period "December 2026", dated 09/12/2026 (S-04.05.06, S-05.03.01, S-05.03.02):

   | GL Account | Description | Debits | Credits |
   |---|---|---:|---:|
   | Cost of Goods Sold - Products | CUST008 - ELEC-0001 x 2 @ 486.6989 | 973.40 | |
   | Inventory - Components | CUST008 - ELEC-0001 x 2 @ 486.6989 | | 973.40 |
   | Product Sales - Domestic | CUST008 - ELEC-0001 x 2 @ 866.92 | | 1,733.84 |
   | Cost of Goods Sold - Products | CUST008 - OFFC-0001 x 3 @ 29.0518 | 87.16 | |
   | Inventory - Finished Goods | CUST008 - OFFC-0001 x 3 @ 29.0518 | | 87.16 |
   | Product Sales - Domestic | CUST008 - OFFC-0001 x 3 @ 62.21 | | 186.63 |
   | Accounts Receivable - Trade - Great Holdings Company | CUST008 | 2,059.70 | |
   | Payroll Taxes Payable | CUST008 | | 139.23 |
   | **Total** | | **3,120.26** | **3,120.26** |

   Cost of sales is posted at the item's standard cost (486.6989 and 29.0518), sales at the order price, the
   receivable at the invoice total including tax. The sales tax goes to "Payroll Taxes Payable": that is the
   account the seed gives the California tax authority. No discount row appears because there is no discount.
   (S-04.05.01, S-04.05.02, S-04.05.03, S-04.05.04, S-04.05.05, S-05.03.04, S-05.03.05)

   ![GL postings of invoice 1](briefing/img/d-03.png)

   Every account is shown by name here because legacy's user page gave this new account the right to view
   every ledger account. The seeded administrator may view only 46 of the 259 accounts, and would see
   "Other GL Accounts" for the stock rows (S-05.03.03).

---

### E. Stock administrator (about 3 minutes)

Account `erp-1-wt-stock`, role "Manufac/Stock Admin". The stock administrator sees the stock the invoice took
out of the warehouse.

1. Sign in as `erp-1-wt-stock`, tab **Inventory**. This role also has transactions such as "Inventory
   Adjustments" and "Inventory Location Transfers". (S-01.04.02)

   ![Inventory tab of the stock administrator](briefing/img/e-01.png)

2. **Inventory Item Movements**, Stock Code `ELEC-0001`, **Show Stock Movements**. One row: **Sales Invoice 1**,
   09/12/2026, User ID admin (the walkthrough script invoiced the prepared order as the seeded administrator),
   Customer CUST008, Branch "MAIN - Great Holdings Company - Headquarters", **Quantity -2**, Reference 1 (the
   order), Price 866.92, Discount 0.00%%, **New Qty 747** (749 before). (S-05.04.03, S-05.04.04, S-05.04.06)

   ![Movements of ELEC-0001](briefing/img/e-02.png)

3. Click **Show Stock Status** (below the list). Page **Stock Status**, "ELEC-0001 - Digital Adapter : in units
   of : each": one row, Main Warehouse, Quantity On Hand **747**, Re-Order Level 187, **Demand 1** (the open
   order 2 of the salesperson's customer), In Transit 0, Available **746**, On Order 0. Only Main Warehouse is
   listed because legacy's user page lets a new account view only its default location. (S-05.04.05)

   ![Stock status of ELEC-0001](briefing/img/e-03.png)

---

### F. Salesperson (about 5 minutes)

Account `erp-1-wt-salesrep`, role "Inquiries/Order Entry" like the staff member in A, but linked to the
salesperson **WT1** ("erp-1-wt-salesperson"). A salesperson login sees only the customers and orders of its own
salesperson. WT1 has one customer, ERP1WTF "erp-1-wt-customer of WT1", with one open order, order 2
(`erp-1-wt-rep-order`).

Why not a seeded salesperson: legacy's user page cannot link an account to any of them. Their codes have four
characters (SLS1 to SLS4), the account record keeps three, and the account is not created; the page then shows
nothing but its title. The script therefore created a salesperson with a three-character code, as legacy's own
salesperson page requires.

1. Sign in as `erp-1-wt-salesrep`. The menu is the same as in A step 2. (S-01.03.08)

   ![Salesperson main menu](briefing/img/f-01.png)

2. **Outstanding Sales Orders/Quotations**. Set **Due Date From** 1 December 2026 and **Due Date To** 31 December
   2026 as in A step 30, click **Search**. Only **order 2** (erp-1-wt-customer of WT1, erp-1-wt-rep-order) is
   listed; order 3 of A (salesperson Mary Marketing) is not, though A's staff member saw both. (S-03.01.11)

   ![Outstanding orders: own only](briefing/img/f-02.png)

3. Main Menu, tab **Receivables**, **Select Customer**, click **Search Now** with nothing typed. A box "Note:
   Sales-person Login : Your account enables you to see only customers allocated to you". Only one customer
   matches, so legacy selects it at once: "Customer : ERP1WTF - erp-1-wt-customer of WT1 - 555-0199 has been
   selected" (with the geocode error box). (S-05.01.03)

   ![Customer search: own customers only](briefing/img/f-03.png)

4. Main Menu, **Sales** tab, **New Sales Order or Quotation**, Part of the Customer Branch Name `Great Holdings`,
   **Search Now**: "INFORMATION Message : No Customer Branch records contain the search criteria - please try
   again - …". The salesperson cannot take an order for another salesperson's customer. (S-02.01.04)

   ![Order entry: another salesperson's customer is not found](briefing/img/f-04.png)

5. Type the address `http://127.0.0.1:18490/CustomerInquiry.php?CustomerID=CUST008`. A red box "ERROR Report :
   You have no authority to review this data" and nothing of the account. (S-05.02.02)

   ![Another salesperson's customer account refused](briefing/img/f-05.png)

6. Type the address `http://127.0.0.1:18490/OrderDetails.php?OrderNumber=1`. The prepared order of Great Holdings
   Company (salesperson Susan Service) is shown in full: the order view has no salesperson check, unlike the
   lists and the account inquiry. That is how legacy behaves today (S-03.02.01, B-69).

   ![Another salesperson's order shown](briefing/img/f-06.png)

## 3. Glossary

Terms the design will use. "Seen at" names the walkthrough step (A6 = walkthrough A, step 6).

| Term | Meaning | Seen at |
|---|---|---|
| **Customer** (debtor) | The account that is invoiced and owes the money; legacy's tables call it a *debtor* | A4 |
| **Branch** | One delivery point of a customer, with its own address, salesperson, shipper, warehouse and tax group; every order is for one branch | A4 |
| **Item** (stock item, part code) | Something sold, identified by its code (e.g. `FOOD-0002`) | A5 |
| **Location** (warehouse) | Where stock is held and dispatched from; quantities are kept per item per location | A9, E2 |
| **QOH** | Quantity on hand: what is in stock (at a location, or summed over all) | A6 |
| **Price list** (sales type) | The set of prices a customer buys at; the item's price is looked up in the customer's list when a line is added | A6 |
| **Quick entry** | A grid for typing item codes and quantities directly instead of searching | A7–A8 |
| **Order line** | One item and quantity on an order, with its price, discount and due date | A6 |
| **Due date** | The date a line is due for delivery; the outstanding-orders search filters on it | A12, A30 |
| **Customer reference** | The customer's own reference for the order (their purchase-order number), stored on the order | A10 |
| **Quotation** | An order flagged "quotation only": priced and stored, never dispatched until turned into an order | A27–A31 |
| **Outstanding orders** | Orders (or quotations) with at least one line not completed | A12 |
| **Credit limit / credit status** | The most a customer may owe, and a status (e.g. on hold) that can stop or warn order entry | A4 |
| **Dispatch** (confirm dispatch) | Recording that goods left the warehouse; in legacy it is the same step as invoicing | A15 |
| **Invoice** | The bill for what was dispatched; written once, posting to stock, receivables and the ledger together | A17 |
| **Back order** | What was ordered but not dispatched, left open on the order for a later dispatch | A16 |
| **Cancel the balance** | The other choice at dispatch: close the undispatched quantity instead of back-ordering it | A16 |
| **Freight** | A delivery charge added to an invoice | A15 |
| **Tax group / tax authority** | A branch's tax group says which tax authorities (e.g. a state's sales tax) charge tax on its invoices, at the rates of the item's tax category | A15, D3 |
| **Stock movement** | A record that stock went in or out of a location, with the quantity and the quantity on hand after it | A26, E2 |
| **Standard cost** | The fixed cost per unit legacy holds for an item; cost of sales is posted at it | D3 |
| **General ledger (GL)**, **ledger row** | The company's accounts; each invoice posts rows that add up to zero (debits positive, credits negative) | D3 |
| **Receivables (AR)**, **debtors control** | What customers owe; each invoice adds to the customer's account and to the receivables account in the ledger | A22, C5 |
| **Cost of sales (COGS)** | The cost of the goods sold, posted when they are invoiced | D3 |
| **Period** | The accounting month a posting belongs to | D3 |
| **Audit trail** | The record of every change to the data, with the user and the time | — (not on a page in the slice) |
| **Role**, **permission (token)** | A user has one role; a role is a set of permissions; every page needs one | A2, B1 |
| **Customer login** | A user tied to one customer, who sees only that customer's orders and account | B1 |
| **Salesperson login** | A user tied to a salesperson, whose lists show only that salesperson's customers | F2 |
| **Lockout (blocked user)** | A user blocked after repeated failed sign-ins until an administrator clears it | — |
| **QuickBooks Online** | The accounting service (Intuit) each new invoice will also be sent to, in its test ("sandbox") company | — (new; not in legacy) |
| **Parity test** | A test run on both legacy and the new application, comparing what they store and show | — |

## 4. Classes and your decisions

### 4.1 The counts

Every acceptance criterion of the build scope and every quality requirement has one class (952 rows in all, after splitting criteria whose parts get different classes). The four classes are explained at the head of the owner's table.

| Epic | required | convention | gap | leave | Total |
|---|---|---|---|---|---|
| E-01 Sign in and use the application | 70 | 111 | 2 | 13 | 196 |
| E-02 Take a sales order | 201 | 50 | 2 | 20 | 273 |
| E-03 Find and review orders | 42 | 22 | 0 | 19 | 83 |
| E-04 Dispatch and invoice an order | 190 | 47 | 2 | 9 | 248 |
| E-05 See the results of the work | 54 | 25 | 0 | 23 | 102 |
| E-07 Send each invoice to QuickBooks Online | 13 | 1 | 0 | 0 | 14 |
| QR Quality requirements | 30 | 6 | 0 | 0 | 36 |
| **All** | **600** | **262** | **6** | **84** | **952** |

| List | Rows | Table rows (after merging rows that state the same change) |
|---|---|---|
| The owner's table | 127 (46 required in Part A; 79 convention and 2 gap in Part B) | 40 in Part A; 58 (32 with no written source, 24 with one, 2 left as legacy with a backlog item) in Part B |
| What users will see differently | 103 | 82 |
| Legacy defects the new application will fix | 97 (38 of them also in the owner's table) | 72 entries |

The two classifiers differed on 101 of the 952 rows; the doubt rules settled each, and the rows of those that fall in the two tables above show both classes.

### 4.2 The owner's table

Each row is one rule of the slice where a wrong call would be expensive to undo: what is stored, sent, charged or refused, who may do what, or how the application is built. Row ids name a story and one of its acceptance criteria (`S-04.02.03/2` is story S-04.02.03, criterion 2) or a quality requirement (`QR-…`). Every criterion was classed by two classifiers working separately; where they differed, the Row cell shows both classes as "first / second".

The four classes, in one line each: **required**, kept exactly as legacy does it and compared with legacy; **convention**, built the way accepted practice says even where legacy differs; **gap**, legacy is wrong or incomplete but fixing it needs something new, so it is left as legacy has it and a backlog item is opened; **leave**, how a page looks or behaves, kept where it costs nothing.

#### Part A. Kept as legacy does it, because a wrong call would be costly

These rules will be built exactly as legacy has them today. **Strike a row if you want it changed; a row you do not strike stands as written (kept as legacy does it).** A struck row comes back to you as a question before anything is built on it.

| Row | What legacy does | What the other choice would mean | Why kept |
|---|---|---|---|
| S-01.01.01/1b | Signing in asks for the company, chosen from the companies installed; the demo company `weberpdemo` is never offered. | Changing it would change which company a person works in. The new application may hold only one company, so a different choice reshapes how the application is built. | Which company a person works in is structure; the owner decides. |
| S-01.01.08/3 | Signing in again elsewhere does not end earlier sessions: one user can stay signed in on several browsers at once, and the record of signed-in sessions holds only the latest. | Allowing one session per user would sign people out of their other browsers when they sign in again. | It is what a person is permitted to do. |
| S-01.03.06/1 | A user whose role holds exactly two permission tokens, one of them token 1, is treated as a customer signing in for itself (in the seed, role 7). | Marking customer users by an explicit setting on the user (question Q-05) would change who is treated as a customer. | Decides who may do what; no practice to follow. |
| S-01.03.07/1 | A user whose role holds exactly two tokens, one of them token 9, is treated as a supplier; its main menu offers only "View or Amend outstanding offers", "Create a new offer" and "View any open tenders without an offer". | As for the customer row above (Q-05): an explicit setting would change who is treated as a supplier. | Decides who may do what; no practice to follow. |
| S-01.03.07/2 (classes: convention / required) | The seeded role 9 "Supplier Log On Only" holds three tokens (0, 9, 20), so its users are not treated as suppliers: they get the ordinary menu, showing only what their tokens allow. | Classed as convention it would be treated as a fault and role 9 would become a supplier role, losing the menu it has today. Classed as required (chosen), role 9 keeps today's reach. | The code applies its rule as written; it is the seed data that gives role 9 a third token, and the seed is the baseline. What role 9 may reach is a permission. |
| S-02.01.04/4 | On the delivery details any current salesperson can be chosen for the order; the user's own salesperson code is preselected. | Limiting a salesperson to their own code would stop staff entering orders on a colleague's behalf. | Who an order may be credited to is a permission (question Q-16). |
| S-02.01.05/1, S-02.01.05/2, S-02.01.05/3 | When a customer is chosen for an order, its credit status decides: "disallow invoices" = 1 refuses the customer with "The <customer name> account is currently on hold please contact the credit control personnel to discuss" and shows the branch search again; = 2 warns "The <customer name> account is currently flagged as an account that needs to be watched. Please contact the credit control personnel to discuss" and the order goes on; any other value goes on without a message. | Other statuses could stop or warn (question Q-10); that would change which customers staff can take orders for. | What is refused and what a message tells the person. |
| S-02.01.05/5 | The credit status is checked only when the customer is chosen, not when the order is placed or changed. | Checking again at placing or changing would refuse orders legacy accepts today (questions Q-10, Q-18). | What is refused. |
| S-02.01.06/2a | A customer signing in for itself and starting an order is refused when its credit status has any "disallow invoices" value other than 0, with "Sorry, your account has been put on hold for some reason, please contact the credit control personnel." (stricter than the staff rule above). | Applying the staff rule would let customers on a status of 2 order for themselves. | What is refused, and the message's facts (Q-10). |
| S-02.01.09/3 | When the customer of an order in progress is changed, lines already on it keep their price, discount and stock-on-hand figure; they are not priced again for the new customer. | Re-pricing would change what the new customer is charged (question Q-14). | What is charged. |
| S-02.02.02/2 | "On Demand" for an item at a location is: the quantity still to deliver on unfinished lines of orders that are not quotations, plus that quantity times the bill-of-materials quantity for ordered items made from this item, plus what open work orders there still need of it. | A different definition would change a figure staff decide on (open discrepancy D-21). | A figure shown and what it includes. |
| S-02.02.13/2a | A line of a bought or manufactured item whose quantity is more than the stock on hand at the order's location (as read when the line was added) is marked as short. | Re-reading stock (for example when the location changes, D-16) would change which lines are shown as short. | A fact shown and the figure it is judged on. |
| S-02.03.04/2 | When a GP % differing from the line's by 0.01 or more is entered, the price becomes cost x rate / (1 - (GP % + discount %) / 100), with "Recalculated the price from the GP % entered - the GP % was <old> the new GP % is <new>". | A corrected formula (suspected bug B-51 notes that it adds GP % and discount %) would charge a different price. | What is charged. |
| S-02.03.07/2 | A discount-matrix rate other than 0 replaces the discount of every line in that discount category, including discounts typed by hand and sell-through support. | Following the manual (discrepancy D-18), hand-typed discounts would survive, and customers would be charged differently. | What is charged. |
| S-02.04.05/1 | Placing an order, or committing changes to one, makes no credit check. | A check there would refuse orders legacy accepts (Q-18). | What is refused. |
| S-02.05.03/3 (classes: required / convention) | The delivery country starts as the branch's country only when that is spelt exactly as a name in the country list, else blank. Every seeded branch holds "USA", which is not in the list, so orders are stored with a blank country unless one is chosen. | Classed as convention, the new application would fill in the branch's country, and stored orders, invoice addresses and what is sent to QuickBooks would carry a country legacy leaves blank. Classed as required (chosen), the blank stays. | Not a fault in the code: the seed's "USA" is the inconsistency, and the seed is the baseline; the stored country reaches the invoice and QuickBooks. |
| S-02.05.04/3 | Any valid date is accepted for delivery; dates are not checked against today. | Refusing past dates (question Q-20) would stop staff recording a past delivery date. | What is permitted. |
| S-02.06.01/4, S-02.08.03/3 | No work order is created when an order is changed or when a quotation becomes an order (a contract quotation excepted, S-02.07.06). | Creating work orders in those cases too (Q-18) would store records legacy does not. | What is stored. |
| S-02.08.02/4 | The credit check on lines (S-02.04.03) also applies while a quotation is being entered. | Skipping it for quotations (Q-18) would let quotations exceed credit. | What is refused. |
| S-03.01.01/3a | Opening the order search without choosing a location limits the list to the user's default stock location. | Listing every location would change what staff see first. | What a list includes. |
| S-03.01.02/3 | Order Date From and Order Date To both start at today and are applied inclusively to the order date. | Without the date range (suspected bug B-54 argues the code meant to drop it) the first list would show all outstanding orders. | What a list includes; the code's intent is not plain. |
| S-03.01.02/4 | Due Date From and Due Date To both start at today; an order is listed when at least one of its unfinished lines is due inside the range. | Without the default (question Q-21), every outstanding order would be listed. | What a list includes. |
| S-03.01.03/4 | In "Overdue Only" the due-date range still applies, so with the default range (today to today) nothing is ever listed. | Dropping the range there (suspected bug B-55) would make "Overdue Only" show overdue orders. | Follows from keeping the due-date default; the least sure row in Part A. |
| S-03.01.04/3 (classes: required / convention) | An order number typed into the search is still limited by the order-date range on the form (default today); an order number reached by a link has no date limit. | Classed as convention, a typed order number would find the order whatever its date. Classed as required (chosen), it is found only within the dates on the form. | The date fields are visible on the form and apply to the search; not plainly against intent. |
| S-03.01.05/1 | A customer reference lists orders whose reference equals it exactly, in the chosen mode and within the order-date range; location, customer, item and due-date filters are ignored. | Applying the other filters or dropping the date range (B-54) would change what is found. | What a list includes. |
| S-05.02.04/3 | In the seed every credit status, "No hold" included, disallows invoicing, so every seeded customer's account shows "ACCOUNT ON HOLD". | Changing the seeded statuses (question Q-36) would make "No hold" customers show as not on hold. | Data the new database is seeded with. |
| S-05.03.03/3 | In the seed the System administrator may view 46 of the 259 ledger accounts; the stock accounts 1410, 1430, 1450 and 1470 and the sales-discount account 4110 are not among them, so the stock posting of most invoices shows as "Other GL Accounts". | Seeding wider account visibility (question Q-39) would show those postings by account. | Data the new database is seeded with. |
| S-04.01.03/2, S-04.01.03/3 (classes: required / gap) | Opening or invoicing an order for dispatch does not check the customer's credit status (even one that disallows invoices) or credit limit, nor that the branch still allows transactions or the dispatch location still allows invoicing. | Classed as gap, the missing checks would be a known shortcoming put on the backlog, to be added later, and would then refuse invoices legacy allows (question Q-23). Classed as required (chosen), invoicing stays as permissive as legacy. | Order entry already checks these; it is not shown that invoicing was meant to check again. |
| S-04.01.08/4 | Tax rates are read when the order is opened for dispatch; changes to the tax tables after that do not affect the dispatch in progress. | Reading them at processing would change the tax charged when tables change meanwhile. | What is charged, compared to the cent. |
| S-04.02.02/2b (classes: required / leave) | The tax-rate input on the dispatch page accepts at most 4 characters. | Classed as leave, it would be page behaviour and the new page could accept longer rates. Classed as required (chosen), the limit on which rates can be typed stays. | The limit is set in the code and limits which rates can be charged. |
| S-04.02.02/4 | Anyone who may invoice may override a tax rate; no further permission is needed. | A separate permission (question Q-28) would stop some invoicing staff changing rates. | A permission. |
| S-04.02.03/2 | A negative freight charge (a freight credit) is accepted on an invoice. | Refusing it would stop staff giving a freight credit on the invoice. | What is charged; not plainly wrong. |
| S-04.02.11/5, S-04.05.03/5 | A ledger posting to an account that is not in the chart of accounts fails, and the whole invoice is rolled back. In the seed the freight account 5600 is not in the chart, so an invoice with a freight charge fails (inferred from the schema; not run). | Posting freight to another account (question Q-25) would let invoices with freight go through. | What is stored. |
| S-04.05.01/5 | An item marked as a dummy (no stock) that has a cost also credits its category's stock account. | Not posting it (suspected bug B-106) would change the ledger. No dummy items are in the seed (Q-30). | Ledger data; not shown to work against legacy's intent. |
| S-04.05.06/4 (classes: required / leave) | An invoice's ledger rows are written in this order: for each line cost of sales, stock, sales, discount; then debtors, freight, and tax per authority. | Classed as leave, the order would be a detail of how rows are listed. Classed as required (chosen), it is kept because the order decides which row absorbs rounding (S-04.05.07). | It decides what the ledger stores. |
| S-04.06.03/3 | When a partly invoiced line is completed, the record of the shortfall ignores the quantities invoiced before, so a shortfall of 0 can be recorded. | Recording only real shortfalls (B-93, Q-29) would store fewer records. | What is stored. |
| S-04.06.04/3 | Whether a dispatch is on time is judged against the order header's delivery date, not the line's due date. | Using the line's due date (Q-31) would change which records are stored. | What is stored. |
| S-04.06.05/2 | Invoicing an order sets every open picking list of that order to "Invoiced" and closes it, even when the order is only partly invoiced. | Closing only the lists invoiced (Q-32) would leave some open. | What is stored. |
| S-04.06.09/1a, QR-09/1 | With the audit trail on (seed: kept 1 month), every change the slice makes to stored data, an invoice's included, is recorded with the clock time and the user, and kept for the number of months set (purged only when database maintenance is switched on, which it is not in the seed). | Recording less, or keeping it for a different time (question Q-04), would change what is kept. The record's form cannot be legacy's (legacy stores the database statement; see S-01.05.03/1b in Part B). | What is stored and kept, and a figure the organisation set. |
| QR-29/1 | (Legacy has no QuickBooks link.) Posting an invoice never depends on an outside system. In the new application an invoice will not fail because QuickBooks or the network is unavailable; an invoice not yet in QuickBooks is sent when it can be reached. | Making the invoice wait for QuickBooks would stop staff invoicing whenever QuickBooks is down. | Decides the structure of the QuickBooks link; ties to the design-gate decision on how invoices reach QuickBooks. |

#### Part B. Where a practice or a fix changes a rule

In these rows the new application will follow accepted practice, or fix a legacy fault, in a way that changes a rule: what people can do, what is stored, sent or charged. **Strike a row to keep legacy's behaviour; it then becomes required and is built as legacy does it. A row you do not strike stands.** Rows resting on judgment alone, with no written source, come first.

##### B1. No written source (these rest on judgment alone)

| Row | What legacy does | What the new application will do | Practice or fix | Source | What people will no longer be able to do |
|---|---|---|---|---|---|
| S-01.01.01/4b | A correct password stores the time as the user's last visit before the maintenance and role checks, so also when the sign-in is then refused. | Stores the last visit only when the sign-in succeeds. | Record a sign-in only when it succeeds. | no written source | Nothing (a refused sign-in no longer counts as a visit). |
| S-01.03.05/5 | A page's checks on typed text see the text after the application has encoded it for display, so a new password `&` counts as 5 characters (`&amp;`) and passes the 5-character minimum. | Checks the length of the text as typed. | Fix of a legacy fault (UserSettings.php:45-49 after session.php:98-124). | no written source | Choose a password that only passes because of the encoding. |
| S-01.05.02/4a, S-01.05.11/3, S-04.02.11/1, S-04.03.01/2 | The invoice number (and any missing accounting periods) is taken before the invoice's own transaction starts (ConfirmDispatch_Invoice.php:764-773), so a failed invoice leaves a gap in the invoice numbers; the order number is taken inside its transaction. Taking it outside the transaction also means two invoices processed at the same moment could read back the same number (inferred). | Takes both numbers inside the transaction, so a failed invoice leaves no gap and each invoice has its own number (question Q-09). | Take the number inside the business transaction; for the same-moment case, check and use in one step (OWASP ASVS 4.0 V11.1.6). | no written source (for gap-free numbering) | Nothing; the invoice numbers after a failure are numbered without a gap. |
| S-01.05.03/4 (classes: required / convention) | A failure to write the audit record does not stop the change. | Fails the change when its audit record cannot be written. | Write the audit record in the same transaction as the change. | no written source | Save a change that cannot be audited. |
| S-01.05.03/5 | Changes made while signing in (last visit, blocked flag, upgraded password hash) are not audited, because the setting is read only after them (LoginFunctions.php:137-139,255-258 before 161). | Audits them like every other change (password values excluded). | Fix of a legacy fault. | no written source | Nothing. |
| S-01.05.08/4b, S-04.02.05/2 | The invoice date picked on the dispatch page is never accepted under the date formats d/m/Y (the seed's) or m/d/Y: the invoice is always dated with the default date, and no message says so (ConfirmDispatch_Invoice.php:597-601,1764; bug B-15). | Uses the date the person picks (question Q-24). | Fix of a legacy fault: the field's help says it is the invoice date, and sibling pages convert the date first. | no written source | Nothing; staff gain the ability to choose the invoice date. |
| S-01.05.10/4 | After the dispatch cut-off time, the earliest dispatch date stays today on Monday to Thursday and on Sunday (DateFunctions.php:1204-1226; bug B-16). | Moves the earliest dispatch date to the next day after the cut-off, as the function's comment and the manual say (D-08). | Fix of a legacy fault. | no written source | Get today as the default dispatch date after the cut-off. |
| S-01.05.13/1, S-01.05.13/2 | A date field left empty becomes 01/01/1000 with "The date does not appear to be in a valid format. The date being converted from SQL format was: ", and the page goes on with that date (DateFunctions.php:391-430, 52-110; bug B-124). | Refuses the empty date with the page's message, or uses the page's default; never stores a year-1000 date. | Fix of a legacy fault. | no written source | Store the date 01/01/1000 by leaving a field empty. |
| S-02.02.05/4b | A line added by file upload or by an address keeps the item code in the case typed (for example `food-0002`), though the item is matched without regard to case (bug B-147). | Stores the item's own code. | Fix of a legacy fault. | no written source | Nothing. |
| S-02.02.08/2b | When one item of a submission is refused, nothing more of that submission is processed (bug B-35). | Refuses that item and processes the rest, as every other refusal does. | Fix of a legacy fault. | no written source | Nothing. |
| S-02.04.03/4b | In one submission, after the first credit warning the later lines are neither checked nor taken off the credit available (bug B-38); in "refuse" mode they get through. | Checks and deducts every line. | Fix of a legacy fault. | no written source | Add lines over the credit limit after the first warning. |
| S-02.05.08/1c | A customer on cash on delivery (terms with 0 days and no day in the following month) gets the order placed even when the delivery details fail their checks (DeliveryDetails.php:290-326; bug B-25). | Refuses failed checks for every customer. | Fix of a legacy fault. | no written source | Place a cash-on-delivery order with invalid delivery details. |
| S-02.06.02/1b (classes: convention / required) | A work order created automatically for a short manufactured item is required by today and starts on the line's due date, so it starts after it is required (DeliveryDetails.php:455-462). | Starts it today and requires it by the line's due date. | Fix of a legacy fault. | no written source | Nothing; the stored work-order dates change. |
| S-02.06.02/4b | After an automatic work order for a serialised item, the item's next serial number is moved to the last number tried plus one more, so one number is never used (bug B-144). | Sets it to follow the last number reserved. | Fix of a legacy fault. | no written source | Nothing. |
| S-02.07.08/1a | A customer signing in for itself and committing changes to its own order is refused and nothing is kept (DeliveryDetails.php:716; bug B-142). | Keeps the stored packing-slip value and saves the commit. | Fix of a legacy fault. | no written source | Nothing; customers gain the ability to change their own orders. |
| S-02.08.03/4 | When a quotation becomes an order, the order is stored with delivery, quote and confirmed dates 1000-01-01 unless all three are typed again (DeliveryDetails.php:963-987; bug B-24, seen on the running application). The same applies to committing changes to an order. | Shows and keeps the stored dates. | Fix of a legacy fault. | no written source | Nothing. |
| S-03.01.01/3b | A user with no default location (the seeded admin) gets no list on first opening the order search, while the location choice shows East Coast Warehouse (SelectSalesOrder.php:512-523,712-714). | Lists the orders of the location it shows as chosen. | A filter form shows the value it actually applied. | no written source | Nothing; the seeded admin's first list now has orders in it. |
| S-03.01.05/3 | When several orders carry the same customer reference, one row is shown, with one of their numbers and the value of all of them added up (bug B-56). | Shows one row per order. | Fix of a legacy fault. | no written source | Nothing. |
| S-03.02.03/1b, S-03.02.03/3 | The invoices listed on the order view are read from the order's comments (split on " Inv "); a comment that is just a number shows as an invoice, and invoices not written into the comment are missing (OrderDetails.php:69-76; bug B-71). | Lists exactly the invoices recorded against the order. | Read from the record of the invoice itself. | no written source | Nothing. |
| S-05.02.08/2 | On the customer account inquiry, every allocation-status choice lists the same transactions; the choice is not applied (bug B-112). | Limits the list as the choice says. | Fix of a legacy fault. | no written source | Nothing. |
| S-05.02.10/3b | On invoices, the GL Entries link also needs the credit permission (token 3): a user with token 8 but not token 3 gets no link (CustomerInquiry.php:282-283), while credit notes and receipts need token 8 only. | Gives the link on invoices by token 8 alone. No seeded role differs. | Fix of a legacy fault. | no written source | Nothing; it widens a permission. |
| S-05.02.10/5 | The PDF link on the customer inquiry leads to the main menu for every user except one who may both credit and view the ledger (CustomerInquiry.php:359,397; bug B-113). | Gives the PDF to every user offered the link. | Fix of a legacy fault. | no written source | Nothing; people get a document they cannot get today. |
| S-05.03.04/4 | The ledger-transaction view shows the expanded rows of a control account whether or not the user may view that account (GLTransInquiry.php:87,104 vs 133; bug B-162). | Applies the same view rule as to every other row. | Fix of a legacy fault: the page's own comment states the rule. | no written source | See control-account rows without the right to view that account. |
| S-05.04.02/2a, S-05.04.02/3 | The stock movements page first queries the configured factory location (in the seed MEL, which is not a location, so it lists nothing) while the location choice shows East Coast Warehouse (StockMovements.php:42; bug B-115). | Queries the location it shows as chosen. | Fix of a legacy fault. | no written source | Nothing; the first view now lists movements. |
| S-04.01.02/4 (classes: required / convention) | Each line of a dispatch carries the item's standard cost as it was when the order was opened for dispatch; that cost is what the invoice posts. | Reads the standard cost when the invoice is posted, so a cost change between opening and processing is posted (cost maintenance is not built). | Read authoritative data at the moment of writing. | no written source | Nothing. |
| S-04.01.03/1 | A quotation can be opened for dispatch and invoiced by its number, though every page offers invoicing only for orders (ConfirmDispatch_Invoice.php:49-98; bug B-87). | Refuses to open a quotation for dispatch. | Fix of a legacy fault. | no written source | Invoice a quotation by typing its address. |
| S-04.02.03/4 | Edits to freight tax rates on the dispatch page are ignored or applied to the wrong tax (ConfirmDispatch_Invoice.php:259-260 vs 566; bug B-84): in groups 2, 3, 4, 5, 8, 9 and 10 the edit is never applied; in groups 6 and 7 the second tax's input replaces the first tax's rate. | Applies each freight-tax rate edit to its own tax. | Fix of a legacy fault. | no written source | Nothing; freight tax overrides start to work. |
| S-04.02.08/3 (classes: convention / required) | With "prohibit negative stock" on, each line is checked alone, so the same item on two lines is not added together (the code says so, ConfirmDispatch_Invoice.php:626). The seed has the setting off. | Checks the total per item and location. | Fix of a legacy fault. | no written source | Take stock below zero by splitting an item over two lines. |
| S-04.02.10/4 (classes: convention / required) | After an invoice is processed, submitting the same form again posts nothing and shows "This page can only be opened if an order has been selected Please select an order first from the delivery details screen click on Confirm for invoicing". | Posts nothing on a repeat, with its own message. | Protection against duplicate submission. | no written source | Nothing. |
| S-04.05.07/3 | When an invoice's ledger rows differ by more than 0.1, "The general ledger entries created do not balance. See your system administrator" is shown, but the invoice stays posted and the success message follows (bug B-88). | Does not post an unbalanced invoice and tells the person. | Fix of a legacy fault. | no written source | Post an invoice whose ledger does not balance. |
| S-04.06.01/4 (classes: convention / required) | Under "cancel the balance", a line with nothing dispatched has its quantity cut to what was invoiced but is not marked complete, so the order stays open with nothing left (ConfirmDispatch_Invoice.php:875-878, 935-942; bug B-94). | Marks the line complete. | Fix of a legacy fault. | no written source | Nothing; such orders now close. |
| S-07.01.03/1b (classes: required / convention) | (Legacy has no QuickBooks link.) | Creates a customer's QuickBooks customer the first time an invoice for that customer is sent, and reuses it afterwards. | Find or create the remote record on first use. | no written source | Nothing. |

##### B2. With a written source

| Row | What legacy does | What the new application will do | Practice or fix | Source | What people will no longer be able to do |
|---|---|---|---|---|---|
| S-01.01.01/3 | The user id is matched without regard to letter case, accents or trailing spaces: `Admin` signs in as `admin`. This comes from the database's default comparison, set nowhere in legacy. | Matches without regard to letter case and holds the id as stored. | Normalised user names. | ASP.NET Core Identity documentation (NormalizedUserName) | Sign in with an accented or trailing-space variant of the user id. |
| S-01.01.06/2b, S-01.01.08/1, S-01.01.08/2 (classes: required / convention) | A table of signed-in sessions is kept: a row per user written on the first request, its page and time updated on every page, deleted at sign-out. | Keeps no such table (the pages that read it are not built). | Use the framework's own sign-in session. | ASP.NET Core cookie authentication documentation | Nothing in the slice. |
| S-01.02.01/1, S-01.02.01/3, S-01.02.02/1b, S-01.02.02/3 | Failed sign-ins are counted in the browser's session, whatever user id is typed: a new browser session starts at 0, so the five-attempt block is bypassed, and failures on different ids count together, so one wrong password can block an id never tried before (bugs B-01, B-03). | Counts failed attempts per user id in the database. | Lock an account after its own repeated failures. | OWASP ASVS 4.0 2.2.1; ASP.NET Core Identity lockout | Escape the block by starting a new browser session. Also changes who gets blocked: no longer an id never tried. |
| S-01.02.01/4 | When the configuration switch `$AllowDemoMode` is on, the counter is reset on every request, so nobody is ever blocked (seed: off). | No such switch: sign-in attempts are always limited. | Brief's floor: no unsafe default. | OWASP ASVS 4.0 2.2.1 | Turn off the sign-in lockout. |
| S-01.02.04/3b | The mail sent when a user is blocked contains, in clear, the password that was tried (bug B-02). | Leaves the password out of the mail. | Never send or log credentials. | OWASP ASVS 4.0 7.1.1; OWASP Logging Cheat Sheet | Read the tried password in the lockout mail (question Q-02). |
| S-01.03.01/2, S-01.03.01/4a, S-01.03.01/5 (classes: convention / required) | The permission check runs on every request to a page, for opening it and for every form; a page not on the permission list is refused to everyone; someone not signed in gets the sign-in form whatever page was asked for. | The same outcome: every request is checked, anything without a rule is refused, and someone not signed in gets only sign-in. | Check access on the server every time; deny by default. | OWASP ASVS 4.0 4.1.1, 4.1.3, 4.1.5; ASP.NET Core authorization docs | Nothing (same outcome). |
| S-01.03.05/2 | Text is stored encoded for display: `O'Brien & Co` is stored as `O&#039;Brien &amp; Co`. | Stores text as typed and encodes it only on display (question Q-08). | Store as typed, encode on output. | OWASP XSS Prevention Cheat Sheet | Nothing; stored text changes form. |
| S-01.03.09/1 | When the setting `HTTPS_Only` is 1, a request not over HTTPS is stopped (seed: 0). | Always requires HTTPS outside local development; no setting. | HTTPS only, with redirect and HSTS. | OWASP Transport Layer Security Cheat Sheet; ASP.NET Core HTTPS docs | Use the application over plain HTTP. |
| S-01.04.07/1 | A new password shorter than 5 characters is refused with "The password entered must be at least 5 characters long". | Refuses passwords shorter than 8 characters and says so. | Minimum password length. | NIST SP 800-63B 5.1.1.2 (8); OWASP ASVS 4.0 2.1.1 (12) | Choose a password of 5 to 7 characters. |
| S-01.04.08/1 | Changing one's password does not ask for the current password (bug B-13). | Asks for the current password. | Re-authenticate before changing a password. | OWASP ASVS 4.0 2.1.5; ASP.NET Core Identity ChangePasswordAsync | Change the password of a signed-in session without knowing it. |
| S-01.05.01/1a, S-01.05.01/3, S-01.05.02/2a (classes: required / convention) | When a database statement fails, the request stops, the open transaction is rolled back, and nothing after it is done. | The same outcome: nothing partial is stored. | Unhandled failure ends the request and rolls back. | Microsoft Learn, Handle errors in ASP.NET Core; EF Core transactions | Nothing (same outcome). |
| S-01.05.03/1b | Each audit record holds the full database statement, including password hashes (bug B-23). | Records the table, key and changed values, never password hashes. | Audit what changed, without secrets. | OWASP Logging Cheat Sheet; OWASP ASVS 4.0 7.1.1 | Read the full statement, or a password hash, in the audit trail. |
| S-01.05.05/1a, S-01.05.05/2 (classes: required / convention) | The setting `LogSeverity` decides which page messages are logged: errors at 1 and above, warnings at 2, information at 3, successes at 4 (seed 4: all). | Logs through the framework's logging, at levels set in its own configuration, not by `LogSeverity`. | Structured logging with configured levels. | Microsoft Learn, Logging in .NET | Set logging by the `LogSeverity` figure. |
| S-01.05.12/3b (classes: convention / required) | A number typed with several decimal points keeps only the last point (includes/MiscFunctions.php:472-474). | Refuses such a number with a message. | Refuse malformed numbers. | OWASP ASVS 4.0 5.1.3 | Type a number with several decimal points. |
| S-02.02.03/3 | An item can be added to an order (quantity 1) by opening order entry at an address carrying its code; no page links to such an address (bug B-08). | Offers no address that adds a line. | An address that only fetches a page must not change data. | RFC 9110 sec. 9.2.1; OWASP CSRF Prevention Cheat Sheet | Add a line by typing such an address. |
| S-02.05.08/4 (classes: convention / required) | Phone and email on the delivery details are not checked. | Refuses badly formed phone and email values. | Validate input on the server. | OWASP ASVS 4.0 5.1.3; ASP.NET Core model validation | Store a malformed phone number or email address. |
| S-02.07.02/1, S-02.07.02/2, S-02.07.02/3, S-02.07.08/2 | When an existing order is changed, each line change (added, quantity, price, discount, narrative, due date, purchase-order line, deleted) is saved at once, before "Commit Order Changes"; leaving without committing keeps those line changes; an added line is first saved at the unrounded price (FOOD-0003 for price list GV: 82.0164) while the page shows 82.02. | Saves all changes together on commit; leaving without committing keeps nothing; the price saved is the rounded one (question Q-12). | Save a set of changes as one unit. | Fowler, Patterns of Enterprise Application Architecture, Unit of Work (no standard) | Leave an order half-changed. |
| S-03.02.01/3 | The order view applies no salesperson or location restriction, so a salesperson can view any order, while the lists and packing slips do restrict (bug B-69). | Applies the same restriction as the lists. | Enforce the same access rule everywhere. | OWASP ASVS 4.0.3 V4.2.1 | A salesperson viewing other salespeople's orders. |
| S-05.02.03/2, S-05.02.03/3 | A customer signing in for itself can name another customer in the inquiry's address and see that account; that customer then becomes its current customer for order entry, order views, invoice prints and order lists (bug B-111). | Shows a customer only its own account, and its current customer never changes. | Check ownership of the record asked for. | OWASP ASVS 4.0.3 V4.2.1 | Read, or act as, another customer's account. |
| S-05.04.05/4 | The stock movements page queries a location sent with the request even when it is not one the user may view (bug B-116). | Refuses a location the user may not view. | Check ownership of the record asked for. | OWASP ASVS 4.0.3 V4.2.1 | Read other locations by a crafted request. |
| S-04.01.01/2b (classes: convention / required) | When the location is not one the user may update, and when no order has that number, the same warning "This order item could not be retrieved. Please select another order" is shown and nothing of the order. | The same outcome: one "could not be retrieved" answer for both, showing nothing of the order. | A refused and a missing record get the same answer. | OWASP ASVS 4.0 4.2.1; OWASP Authorization Cheat Sheet | Nothing (same outcome). |
| S-04.02.01/3, S-04.02.07/3 | A negative dispatch quantity is accepted, and negative lines are posted when at least one other line is positive (bug B-82). | Refuses a quantity below 0. | Check input against its allowed range; a return is a credit note. | OWASP ASVS 4.0 V5.1.4 | Post a negative line on an invoice. |
| S-04.02.02/2a | A tax rate typed on the dispatch page is not range-checked. | Accepts a rate from 0 to 100 percent and refuses others with a message. | Check input against its allowed range. | OWASP ASVS 4.0 V5.1.4 | Charge a negative or above-100 % tax rate. |
| S-04.02.09/1, S-04.02.09/3 (classes: convention / required) | Before posting, the number of the order's open lines is compared with the dispatch in progress; if it differs, it stops with "This order has been changed or invoiced since this delivery was started to be confirmed. Processing halted. To enter and confirm this dispatch/invoice the order must be re-selected and re-read again to update the changes made by the other user"; the dispatch is discarded and nothing is written. | Refuses when the order has changed since it was opened and asks the person to open it again; nothing is written. | Optimistic concurrency. | Microsoft Learn, EF Core Handling Concurrency Conflicts | Nothing; the check now catches any change, not only a change in the number of open lines. |

##### B3. Left as legacy has it, with a backlog item

These are faults whose fix needs something new; the new application keeps legacy's behaviour and a `gap` item records what the fix would need. Strike a row to ask for the fix to be built now instead.

| Row | What legacy does | What the new application will do | Fix it would need | Source | What people would no longer be able to do after the fix |
|---|---|---|---|---|---|
| S-02.05.10/2b (classes: gap / convention) | When freight is calculated and no freight rate is found, every "Place Order" stops with the freight-updated message, quoting "NOT AVAILABLE" as the new freight cost, so the order cannot be placed (DeliveryDetails.php:295; freight calculation is off in the seed). | The same; a backlog item is opened. | Decide what freight to charge when no rate is found: a new input and a charging rule. | no written source | Nothing (orders that cannot be placed today could be). |
| S-04.06.05/3 | No picking list is needed to invoice, although the seed's "require picking note" setting is described as "A picking note must be produced before an order can be delivered" (SystemParameters.php:613-619). | The same; a backlog item is opened (question Q-34). | Picking-list pages, which are not in the build. | no written source | Invoice without a picking list when the setting is on. |

### 4.3 What users will see differently

These rows change how a person is told something, or how the application guards itself, without changing a business rule; the rows that change a rule are in the owner's table above and are not repeated here. Many are legacy faults being fixed; those are also listed, with the fix, under "Legacy defects the new application will fix". Where the two classifiers differed, the Row cell shows both classes as "first / second".

**Strike a row to keep legacy's behaviour; it then becomes required and is built as legacy does it. A row you do not strike stands.**

#### Signing in, sessions and passwords

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-01.01.03/4 | After a refused sign-in, every later page in that browser, sign-out included, shows "Account Error Report" with "Security settings have not been defined for your user account. Please advise your system administrator. It could also be that there is a session problem with your PHP web server"; the sign-in form does not come back until the browser session ends (bug B-20). | The sign-in form, to anyone not signed in. | Fix of a legacy fault; ask anyone not signed in to sign in (ASP.NET Core authentication documentation). |
| S-01.01.04/4 | (Inferred, not run.) Someone refused because the system is in maintenance is left with a session already set up, so the next page is served as signed in (bug B-126). | Nothing is signed in after any refused sign-in. | No session before sign-in succeeds (OWASP ASVS 4.0 V2/V3). |
| S-01.01.05/2 | A request whose session holds no permission list shows "Security settings have not been defined for your user account. Please advise your system administrator. It could also be that there is a session problem with your PHP web server" and stops. | The sign-in form. | An invalid session is asked to sign in (ASP.NET Core authentication and authorization documentation). |
| S-01.01.10/3 | A page asked for before signing in is forgotten: after signing in the person always lands on the main menu. | After signing in, the page that was asked for (if it is an address of this application). | Return to the page asked for (ASP.NET Core cookie authentication, ReturnUrl). |
| S-01.02.02/2 | The attempt that blocks a user shows the "Failed Login" page instead of the sign-in form. | The lockout message at the blocking attempt and after, for any user id typed, so it does not reveal whether the id exists. | Account lockout with generic responses (OWASP Authentication Cheat Sheet). |
| S-01.02.03/1b (classes: required / convention) | A blocked user who types the correct password gets a page titled "Failed Login" saying "Too many failed login attempts You will have to see an authorised person to obtain access to the system"; with a wrong password they get the ordinary "incorrect password" message. | The lockout message, given for any user id at or after its fifth failure whatever password is typed, so it no longer shows that the password was right. | Generic responses on lockout (OWASP Authentication Cheat Sheet, account lockout and authentication responses). |
| S-01.02.03/1c (classes: leave / convention) | The lockout page is always in English, whatever the user's language. | The refusal in the user's language like every other message. | Every message goes through the same translation (no written source). |
| S-01.02.03/2 | A blocked user who types a wrong password gets the ordinary "incorrect password" message, so only the right password reveals the block (bug B-05). | The lockout answer for a blocked id, whatever password is typed. | Generic responses that do not confirm a password (OWASP Authentication Cheat Sheet). |
| S-01.02.03/4 | (Inferred.) Blocking a user does not end a session the user already has open. | The blocked user's open session ends at its next check. | Re-check the user on an open session (ASP.NET Core Identity SecurityStampValidator). |
| S-01.03.03/2 | A change to a user's permissions reaches that user only at the next sign-in. | The change applies without a new sign-in. | Check permissions on every request (OWASP Authorization Cheat Sheet). |
| S-01.03.09/3 | With HTTPS required, a page asked for over plain HTTP is empty: the message "webERP is configured to allow only secure socket connections. Pages must be called with https:// ....." is never printed (bug B-10). | The same page over HTTPS (redirected). | HTTPS redirection (ASP.NET Core HTTPS redirection documentation). |
| S-01.04.07/5 (classes: convention / leave) | The browser refuses a new password shorter than 5 characters or equal to the user id; the hints read "More than 5 characters" and "Must be more than 5 characters and cannot be as same as userid", though 5 characters are accepted. | Hints and the browser check that state the rule the server applies. | Instructions state the actual rule (WCAG 2.1 SC 3.3.2). |
| S-01.04.08/3b | Changing one's password does not end the user's other open sessions. | The other sessions end. | End other sessions after a password change (OWASP ASVS 4.0 3.3.3; ASP.NET Core Identity security stamp). |
| S-01.04.11/1 | A new password typed without its confirmation is ignored, and the settings are reported as updated (bug B-12). | A refusal saying the confirmation is missing. | Fix of a legacy fault (no written source). |
| S-01.04.11/5 | The page returned after saving carries the typed new password and confirmation in its password fields (bug B-129). | Empty password fields. | Never send a password back to the browser (OWASP ASVS 4.0; OWASP Authentication Cheat Sheet). |
| QR-14/1b | The server keeps a session for one hour after the last request whatever the user's timeout, and a request within that hour is served. | A request after the user's own idle timeout, from any tab, must sign in again. | Idle timeout enforced on the server (OWASP ASVS 4.0.3 V3.3.2; OWASP Session Management Cheat Sheet). |
| QR-15/1 (classes: required / convention) | Sign-in attempts are limited (see the owner's table for how); the password change page (UserSettings.php) has no limit on attempts. | Repeated attempts are limited on sign-in and on password change. | The brief's floor for security. |

#### Messages, errors and the page around them

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-01.04.03/3a (classes: convention / leave) | The footer shows "webERP version <version>+<number>" (observed "5.0.1+31"). | No version in the footer. | Do not expose version details (OWASP ASVS 4.0 14.3.3). |
| S-01.04.03/4 (classes: convention / leave) | Messages appear in boxes headed "ERROR Report", "WARNING Report", "INFORMATION Message" or "SUCCESS Report", each with a close button. | The component library's alert, stating its kind in text and announced to screen readers. | Do not rely on colour; announce status messages (WCAG 2.1 SC 1.4.1, 4.1.3; the brief's "Appearance"). |
| S-01.05.01/1b, S-01.05.02/2b, S-04.02.11/3 | When a database step fails, the page shows its header and footer and nothing else, or ends after the totals table on the dispatch page: the "Database Error" box, the rollback wording ("Database Rollback Due to Error Above", "Error Rolling Back Transaction") and the "CRITICAL ERROR! NOTE DOWN THIS ERROR AND SEEK ASSISTANCE" messages are never printed, so the person is not told anything failed (bug B-171). | A message that the operation (or the invoice) was not processed; the detail goes to the log. | Generic failure message, detail logged (OWASP Error Handling Cheat Sheet; ASP.NET Core "Handle errors"; RFC 9457). |
| QR-08/1b, S-02.05.12/3b | Where a database error is shown, it includes the database's own error text (for an order: "The order cannot be added because" or "Unable to add the sales order line" with that text) and the rollback status. | A generic error message with a reference, never the database's text. | Do not show database errors (OWASP ASVS 4.0 V7.4.1; ASP.NET Core "Handle errors"; RFC 9457). |
| S-02.07.08/1b | A commit of order changes that fails comes back with no message at all. | An error saying the changes were not saved. | Report a failure to the person (OWASP ASVS 4.0 V7.4.1; ISO 9241-110:2020). |
| S-01.05.04/3 | A sign-in that clears old audit records also optimises every table and shows "The system has just run the regular database administration and optimisation routine." | No table optimisation at sign-in, and no message. | Database maintenance is run by operations, not by a user's request (SQL Server maintenance documentation; no written source for the message). |
| S-01.05.05/4 | Messages of a request that stops before the page footer (for example the HTTPS-only refusal, or the result of the lockout mail) are neither shown nor logged (bug B-10). | Those messages are shown and logged. | Fix of a legacy fault (no written source). |
| S-01.05.06/3 | A change to the configuration made by someone else reaches a signed-in user only at their next sign-in. | The change applies from the next request. | Settings read on use (ASP.NET Core IOptionsMonitor). |
| S-01.05.06/4 | When the company record is missing, sign-in stops on an almost empty page; "The company record has not yet been set up" is never printed (bug B-10). | A message that the company record is missing, and the application reports itself unhealthy. | Fix of a legacy fault; the brief's floor (health check). |
| S-01.05.07/4b | A mail that fails to send shows "An error was encountered: <error>" ("Unknown error" when there is none). | That the mail was not sent; the error goes to the log. | Generic error to the person, detail logged (OWASP Error Handling Cheat Sheet). |
| S-01.05.07/5 | (Inferred.) When mail is sent by SMTP, a failed send ends the request with an unhandled error instead of that message (bug B-19). | The failure is reported and the work carries on. | Fix of a legacy fault (no written source). |
| S-01.05.08/1b | Dates are typed as text in the company's date format. | The browser's date picker on every date field. | Native date input (HTML date input; WCAG 2.1 SC 3.3.2). |
| QR-25/1 (classes: required / convention) | Pages have addresses ending in `.php`. | A request to an old `.php` address gets the answer set out in the design. | The brief's rule on addresses. |

#### Entering an order

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-02.01.06/1 | After a customer has been refused for being on hold, any later step on that order that does not itself choose a customer (for example a branch search finding several branches) stops with "Sorry, your account has been put on hold for some reason, please contact the credit control personnel."; a new order must be started (bug B-143). | Staff can search for another branch after the refusal. | Fix of a legacy fault (no written source). |
| S-02.01.08/4 (classes: gap / convention) | A branch's special instructions are not shown when an existing order is opened for change. | The same as legacy; a backlog item records the fix. | None: kept as legacy until the fix is built. |
| S-02.01.10/2, S-02.01.10/3 | Starting a new order in one window sends an order in progress in another window back to the branch search, dropping that step's line changes (bug B-146). Orders in progress are told apart by the current time in seconds, so two started in the same second share one; on the legacy environment's fixed clock every new order got 1796810400 and two windows shared one order (seen 2026-12-14). | Starting an order never disturbs another; each order in progress has its own identity. | Fix of a legacy fault; unique identifiers (.NET documentation). |
| S-02.02.04/1c, S-02.02.11/5b, S-02.05.03/1b | Some fields accept more text than the order can store: the purchase-order line reference accepts 20 characters (stored in 10), postal code 40 (stored in 20), and the country list holds names of up to 30 characters (stored in 15); longer values make the save fail with a database error (bug B-31). | Each field accepts only what can be stored. | Check length against what is stored (OWASP ASVS 4.0 V5.1.4). |
| S-02.02.05/3 | After a file upload, "<n> of <rows> rows have been added to the order" counts rows whose code exists, not the lines actually added (bug B-37). | The count of lines actually added. | Fix of a legacy fault (no written source). |
| S-02.02.08/5b | Rows of an item search that were not added get no message (quick entry does report them). | A list of the rows not added. | Say which input was not accepted (ISO 9241-110:2020; Nielsen heuristic 1). |
| S-02.02.11/3b | A line quantity changed to 0 is not applied, with no message. | A message that quantity 0 was not applied. | Tell the person a change was not applied (ISO 9241-110:2020; Nielsen heuristic 1). |
| S-02.02.13/2b, S-04.01.06/1b, S-04.01.06/3, S-03.02.04/3b | Some facts are shown by colour only: a line short of stock on order entry has a pink background; a dispatch line short of stock is highlighted red; on the order view, which kind of date is shown is marked only by red. | The same facts stated in text. | Do not rely on colour (WCAG 2.1 SC 1.4.1; the brief's "Appearance"). |
| S-02.02.15/4 | A quick-entry row with an item code and no quantity stops the page after its heading: nothing is shown and nothing of that submission is added (bug B-149). | A message on that row; the rest is handled. | Server-side input validation (OWASP ASVS 4.0 V5.1.3). |
| S-02.03.01/4b | An item with no price goes on the order at 0 with no message; the warning "There are no prices set up for <item>" is never reached (bug B-33). | That warning. | Fix of a legacy fault (no written source). |
| S-02.03.06/1 (classes: convention / required) | When a line is added, its GP % is worked out on the price before discount; every later recalculation uses the price after discount (formula: (price x (1 - discount) - cost x rate) x 100 / price). Shown only, not stored. | The GP % on the price after discount throughout. | Fix of a legacy fault: one definition (no written source). |
| S-02.04.02/3 | Credit messages when choosing a customer name the branch instead of the customer (bug B-39). | The customer's name. | Fix of a legacy fault (no written source). |
| S-02.05.01/2 (classes: required / convention) | Going to delivery details with no lines on the order shows "This page can only be read if an there are items on the order. To enter an order select customer transactions then sales order entry". | The same refusal (an order with no lines cannot go on), worded and guarded as the new application does it. | The refusal is kept; the wording follows the stack. |
| S-02.05.02/3b | A customer signing in for itself sees no order total in the order summary (bug B-148). | The order total. | Fix of a legacy fault (no written source). |
| S-02.05.08/2 | When the delivery details are refused, the form shows the order's previous details again (only country and shipper keep the values just entered). | The values just entered, with the errors. | Keep what the person typed (GOV.UK Design System validation pattern). |
| S-02.05.13/2b, S-02.07.07/2 (classes of the second: convention / leave) | After placing an order, customers signing in for themselves are offered the staff links too (bug B-40); after updating an order, those links are offered to every user, whatever they hold. | Those links only to staff who may use them. | Fix of a legacy fault: the code's own comment says "customer logon's cannot go here" (no written source). |
| S-02.07.01/2b | Someone who may not change an order from that location gets nothing, with no message. | A message that the order cannot be changed from that location. | Tell the person access is refused (ISO 9241-110:2020; RFC 9457). |

#### Finding and reviewing orders

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-03.01.02/5, S-05.04.01/4b | A date field left empty in the order search or the stock movements page becomes 01/01/1000 with "The date does not appear to be in a valid format. The date being converted from SQL format was: " and is used as the date (bug B-124). | The field's default, or a refusal naming the field. | Fix of a legacy fault (OWASP ASVS 4.0.3 V5.1.3; WCAG 2.1 SC 3.3.1). |
| S-03.01.04/1 (classes: required / convention) | A non-numeric order number shows "The Order Number entered MUST be numeric" and nothing else. | A refusal saying it must be a number (same rule, own words). | Field validation (ASP.NET Core model validation). |
| S-03.01.04/5 | An order number that matches nothing shows the list heading and a total of 0.00, with no message (bug B-56). | No rows, and a statement that no orders were found. | Fix of a legacy fault (Nielsen heuristic 1). |
| S-03.01.06/4b | Nothing on the order search clears a selected customer or item ("Reset" and "Show All" only reset the form in the browser) (bug B-72). | A way to clear the customer and item filter. | Fix of a legacy fault (no written source). |
| S-03.01.07/4 | An item's on-hand quantity in the item search counts its stock once for each unfinished order line of the item, so an item on two outstanding lines shows twice its stock (bug B-160). | The stock summed over locations once. | Fix of a legacy fault (no written source). |
| S-03.01.08/4b | In "Overdue Only" the footer is labelled "Total Quotation(s) Value in <currency>:" (bug B-67). | A footer labelled as orders. | Fix of a legacy fault (no written source). |
| S-03.01.08/5b | Users without permission to see values (token 12) see 0.00 as the footer total (bug B-66). | The total hidden like the rows' values. | Fix of a legacy fault (no written source). |
| S-03.01.09/5, S-05.02.10/4b, S-05.02.11/4 | Links are offered that end in a refusal for users who lack the permission: on the order search the acknowledgement, label and picking-list actions (bug B-58); on the customer inquiry the email link for a customer signing in for itself, and the allocation, email and where-allocated links for anyone (discrepancy D-34). | Only the actions the user may perform. | Offer only actions the user may perform (no written source). |
| S-03.01.12/3a | When the item search finds a single item, the order list is limited to it without saying so. | Which item the list is limited to. | A filtered list states its filters (Nielsen heuristic 1; no written source). |
| S-03.01.12/4, S-05.04.03/3 | When the order search's item search finds nothing, the order list is shown unfiltered by item, with no message; stock movements with none to show shows nothing, not even a table heading. | A statement that nothing was found (the order list's content is otherwise unchanged). | Tell the person a search found nothing (Nielsen heuristic 1). |
| S-03.02.02/2b | On the order view the freight cost is shown unformatted, as stored. | The freight to the currency's decimal places. | Money in its currency's decimals (ISO 4217). |
| S-03.02.04/2b | On the order view the quantity ordered is shown unformatted. | The quantity in the item's decimal places, as quantity delivered already is. | Same format for the same figure (no written source). |
| S-03.02.05/1, S-03.02.05/2, S-03.02.05/3 | The order view with no or a non-numeric order number shows only "Reviewing Sales Order Number 0"; with a number that matches no order, only "Reviewing Sales Order Number <n>"; the page's own message "This page must be called with a sales order number to review" is never shown (bug B-70). | A message that a number is needed, or that the order was not found. | Fix of a legacy fault (OWASP ASVS 4.0.3 V5.1.3; Nielsen heuristic 1). |
| S-03.02.06/2 (classes: convention / gap) | Nothing on the order view says a record is a quotation: the title reads "Reviewing Sales Order Number <n>" and the header "Order Header Details For Order No <n>". | The view says it is a quotation. | A page identifies the kind of record it shows (no written source). |

#### Results: customer account, ledger and stock

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-05.02.01/1b (classes: convention / leave) | A customer named in the inquiry's address becomes the current customer for later pages. | The customer is chosen for that page only. | Stateless server; the selection travels in the address (Fielding 2000, REST, 5.1.3). |
| S-05.02.01/2, S-05.02.01/3 | The customer inquiry with no customer chosen shows an empty account ("Customer:  -", credit limit 0, the five figures as 0, "There are no transactions to display since <date>"); its prompt "To display the enquiry a customer must first be selected from the customer selection screen" and link "Select a Customer to Inquire On" are never shown (bug B-161). | A request to select a customer. | Fix of a legacy fault (no written source). |
| S-05.02.01/5, S-05.04.01/2b | An unknown customer code shows an empty account under "Customer: <code> -" (and becomes the current customer); an unknown item code on stock movements shows " - : in units of : " with no error. | A statement that the customer, or item, was not found. | Say when a record does not exist (OWASP ASVS 4.0.3 V5.1.3; Nielsen heuristic 1). |
| S-05.03.01/2, S-05.03.01/3 (classes: required / convention) | The ledger-transaction view without a type or number shows "This page requires a valid transaction type and number"; with an unknown type, "No transaction of this type with id <type>"; each with a link "General Ledger Menu". | The same refusals in its own words. | Missing or unknown resource answered as such (ASP.NET Core routing and validation; RFC 9110 15.5.5). |
| S-05.03.01/4 (classes: convention / leave) | A known type with a number that has no postings shows the heading (e.g. "Sales Invoice 99") and a Total row of 0.00 / 0.00, with no message. | As legacy (a "nothing found" note is on the polishing list for later). | None: kept as legacy. |
| S-05.04.01/1b | The stock movements form marks the item code required, but only the browser enforces it: with no code the page lists nothing and the heading names no item. | A refusal saying the item code is needed. | Enforce required fields on the server and say so (OWASP ASVS 4.0.3 V5.1.3; WCAG 2.1 SC 3.3.1). |
| S-05.04.04/4 | Discounts on sales-invoice and credit-note movements show a doubled percent sign (e.g. "0.00%%") (bug B-117). | A single "%". | Fix of a legacy fault (no written source). |
| S-05.04.05/2b | The stock usage and outstanding-orders links on stock movements carry the location queried (on opening, the factory location MEL), not the location shown (bug B-115). | Links for the location shown. | Fix of a legacy fault (no written source). |

#### Dispatch and invoice

| Row | What legacy shows | What the new application will show | Practice behind it (source) |
|---|---|---|---|
| S-04.01.10/3 | The displayed gross total adds the freight as formatted text, so a freight of 1,000 or more is added as 1 (stored amounts are right) (bug B-90). | The true gross. | Fix of a legacy fault (no written source). |
| S-04.01.12/1, S-04.07.02/1, S-04.07.02/2 | Opening the dispatch page with no order shows "This page can only be opened if an order has been selected Please select an order first from the delivery details screen click on Confirm for invoicing" and a link "Select a sales order to invoice"; the batch/serial page without a line or a dispatch in progress shows "This page can only be opened if a line item on a sales order to be invoiced has been selected. Please do that first" or "This page can only be opened if a sales order and line item has been selected Please do that first", with a link. | The address carries the order (and line); without a valid one the person is sent to the order search with a message. | A page that needs a record tells the person and leads to where it is chosen (no written source). |
| S-04.01.12/2 | An order number given to the dispatch page is remembered even when the order could not be opened; later, with no number, the page shows an empty dispatch form (no customer, no lines, totals 0.00) whose processing is refused with "There are no lines on this order with a quantity to invoice. No further processing has been done" (bug B-172). | The "select an order" answer whenever no order is identified. | Fix of a legacy fault (no written source). |
| S-04.02.01/2b | A dispatch quantity over what may be dispatched is refused silently: the line keeps its previous quantity (bug B-83). | A message on the field; nothing is processed until it is corrected. | Identify input errors (WCAG 2.1 SC 3.3.1, 3.3.3). |
| S-04.02.03/3 | A non-numeric freight is shown as 0 but kept as typed and used in the sums (inferred: the request then ends with an error) (bug B-89). | A refusal with a message. | Server-side input validation (OWASP ASVS 4.0 V5.1.3). |
| S-04.02.04/3b | After recalculating, the balance action ("back order" or "cancel") shows back order again, whatever was chosen, and the invoice is processed under back order unless chosen again (bug B-108). | The action chosen. | Fix of a legacy fault (no written source). |
| S-04.02.04/4 | The dispatch in progress is kept on the server until processed or another order is opened; leaving the page cancels nothing, so it can be resumed. | Nothing is kept on the server before processing; leaving the page may discard the entry. | Unsaved edits live in the browser until submitted (no written source). |
| S-04.02.06/2b | A value that is not a number (empty included) is refused by the browser with "The number format is wrong"; one that reaches the server and is not a whole number, or is empty, makes the invoice fail and roll back. | A message that the value must be a whole number; nothing is processed. | Identify input errors; server-side validation (WCAG 2.1 SC 3.3.1; OWASP ASVS 4.0 V5.1.3). |
| S-04.02.09/2 (classes: convention / required) | When a line's quantities have changed since the dispatch was opened, it shows "Orig order for <line> has a quantity of <q> and an invoiced qty of <qi> the session shows quantity of <q2> and quantity invoice of <qi2>", the error "This order has been changed or invoiced since this delivery was started to be confirmed Processing halted. To enter and confirm this dispatch, it must be re-selected and re-read again to update the changes made by the other user" and a link "Select a sales order for confirming deliveries and invoicing". | A refusal asking the person to open the order again, without the per-line quantities or the link. | Optimistic concurrency (Microsoft Learn, EF Core Handling Concurrency Conflicts). |
| S-04.02.09/4 | Two submissions of the same dispatch at the same moment can both pass the check and both post (bug B-85). | One of them is refused. | Check and post in one step (OWASP ASVS 4.0 V11.1.6). |
| S-04.02.09/5 | The order checked and posted is the last order the user opened, not necessarily the one in this window, so a dispatch in one window can post against another window's order (bug B-86). | The order the dispatch was opened for. | Fix of a legacy fault (no written source). |
| S-04.07.01/4a (classes: convention / required) | A batch or serial quantity that is not numeric is refused with "The input quantity must be numeric". | The same refusal at the field, in its own words. | Identify input errors (WCAG 2.1 SC 3.3.1). |
| QR-06/1c | A failed invoice uses up its number, leaving a gap in the invoice numbers. | No gap after a failed invoice. | Sequential invoice numbering (e.g. Council Directive 2006/112/EC Art. 226(2)). |

### 4.4 Legacy defects the new application will fix

Each entry is a fault in legacy, shown from its code (cited as file:line at commit 406fef8) or on its pages, where legacy plainly works against its own evident intent. The new application fixes it, and each fix is listed in `docs/differences.md` as a `legacy-bug`. Grouped by the suspected-bug item (B-…) of the requirements; where no bug item fits, by story. Rows marked **[owner's table]** change a rule and also appear in the owner's table above, where you can strike them; the others change only how a person is told or how the application guards itself, and most of them also appear under "What users will see differently".

#### Signing in, sessions and permissions

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-01 | S-01.02.01/1, S-01.02.01/3, S-01.02.02/1b **[owner's table]** | Failed sign-ins are counted in the browser's session, so starting a new session (dropping the cookie) starts again at 0 and the five-attempt block never comes. | includes/LoginFunctions.php:31,248-258; includes/session.php:94-96 | Count failed attempts per user id in the database. |
| B-03 | S-01.02.02/3 **[owner's table]** | Because the count is per session, failures on different user ids add up, so one wrong password can block an id never tried before. | includes/LoginFunctions.php:31,253-258 | Count per user id (same fix as B-01). |
| B-09 | S-01.03.04/3b | Any submitted form carrying a field named `CompanyNameField` skips the form check on every page, though only the sign-in form is meant to. | includes/session.php:368-380 | Exempt nothing by field name. |
| B-10 | S-01.03.09/3, S-01.05.05/4, S-01.05.06/4, S-05.02.08/3 | Messages queued just before a request stops are never printed or logged: the HTTPS-only refusal gives an empty page, a missing company record an almost empty one, and an invalid choice on the customer inquiry stops the page without "The balance status should be all or zero balance or not zero balance". | includes/session.php:301-307; includes/MiscFunctions.php:47-69; includes/footer.php:7-68; includes/GetConfig.php:83-86; CustomerInquiry.php:59-61 | Show and log every message; redirect to HTTPS; report a missing company record (and report unhealthy); refuse an invalid choice with a message. |
| S-01.03.09 | S-01.03.09/2 | With HTTPS required, the check runs after the sign-in has been processed, so a password sent over plain HTTP is accepted before the refusal. | includes/session.php:176-183 before 301-307 | Redirect to HTTPS before anything is processed. |
| B-12 | S-01.04.11/1 | A new password typed without its confirmation is ignored, while the settings are reported as updated. | UserSettings.php:43-105 | Refuse it and say the confirmation is missing. |
| S-01.03.05 | S-01.03.05/5 **[owner's table]** | The password length check counts the text after it has been encoded for display, so `&` (stored as `&amp;`) passes the 5-character minimum. | UserSettings.php:45-49, after includes/session.php:98-124 | Check the length of the text as typed. |
| B-20 | S-01.01.03/4 | After a refused sign-in, every later page in that browser shows an account error instead of the sign-in form (seen on the running application). | includes/session.php:176-183,275-289,312-319 | Show the sign-in form to anyone not signed in. |
| B-21 | S-01.01.07/3, S-01.01.07/4 | The user's idle timeout is never applied on the server: it is set before the session is loaded, so sessions last the server's hour (3600 seconds in the seed) whatever the user's timeout, and a request after the timeout is still served. | includes/session.php:70-84 | Refuse a session idle longer than the user's timeout. |
| B-126 | S-01.01.04/4 | (Inferred.) A sign-in refused for maintenance leaves the session filled, so the next page is served as signed in. | includes/LoginFunctions.php:98-161 before 238-246; includes/session.php:176-183 | Leave nothing signed in after any refused sign-in. |
| B-128 | S-01.02.04/5a | The lockout mail always goes through the server's own mail program, ignoring the company's mail settings, because they are loaded only after a successful sign-in. | includes/LoginFunctions.php:161 vs 253-268; includes/GetConfig.php:91-116 | Send it through the configured mail relay, encrypted and authenticated where the relay offers it. |

#### Platform: errors, audit, dates and numbers

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-171 | S-01.05.01/1b, S-04.02.11/3 | Database error messages, including every "CRITICAL ERROR!" message of the invoice, are never printed: the person sees a cut-off page and is not told anything failed (seen on the dispatch page with the freight row failing). | includes/ConnectDB_mysqli.php:57-95; includes/footer.php:7-22 | Tell the person the operation was not processed; log the detail. |
| S-01.05.03 | S-01.05.03/5 **[owner's table]** | Changes made while signing in (last visit, blocked flag, upgraded password hash) are not audited, because the audit setting is read after them. | includes/LoginFunctions.php:137-139,255-258, before the configuration is read at 161 | Audit them like every other change (password values excluded). |
| B-19 | S-01.05.07/5 | (Inferred.) When mail is sent by SMTP, a failed send ends the request with an unhandled error instead of the "Email not sent" message. | includes/MiscFunctions.php:761-913 | Report the failure and carry on. |
| B-15 | S-01.05.08/4b, S-04.02.05/2 **[owner's table]** | The invoice date picked on the dispatch page is checked without being converted, so under the seed's date format it is always refused and silently replaced by the default date. | ConfirmDispatch_Invoice.php:597-601,1764; includes/DateFunctions.php:52-110 | Use the date the person picks. |
| B-16 | S-01.05.10/4 **[owner's table]** | After the dispatch cut-off, the earliest dispatch date stays today on Monday to Thursday and on Sunday, against the function's own comment and the manual (D-08). | includes/DateFunctions.php:1204-1226 | Move to the next day after the cut-off. |
| B-124 | S-01.05.13/1, S-01.05.13/2 **[owner's table]**; S-03.01.02/5, S-05.04.01/4b | An empty date field is converted to 01/01/1000 with a stray format message, and that date then passes the date check and is used. | includes/DateFunctions.php:391-430, 52-110; SelectSalesOrder.php:14,691-710 | Use the field's default or refuse the entry; never use a year-1000 date. |
| B-127 | S-01.05.11/4; S-04.03.01/2 **[owner's table]** | (Inferred, not run.) The invoice number is taken outside any transaction and read back in a separate step, so two invoices processed at the same moment can get the same number, and a failed invoice leaves a gap; nothing in the database refuses a duplicate. | includes/SQL_CommonFunctions.php:5-27; ConfirmDispatch_Invoice.php:766 | Take the number inside the invoice's transaction, with a unique constraint. |

#### Entering an order

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-143 | S-02.01.06/1, S-02.01.06/2b, S-02.01.06/3 | After staff choose a customer that is refused for being on hold, the refused customer stays on the order, and the check meant for customers ordering for themselves then blocks every later step with "Sorry, your account has been put on hold for some reason, please contact the credit control personnel.", with a stricter test than the one at selection. | SelectOrderItems.php:509-580 | Staff can search again after the refusal and never reach the customers' check. |
| B-146 | S-02.01.10/2, S-02.01.10/3 | An order in progress is identified by the current time in seconds, and part of its state is kept per browser session, so a new order started in another window (or in the same second) disturbs or shares it (seen on the legacy environment, 2026-12-14). | SelectOrderItems.php:66-71,88-96,323-334 | Give each order in progress its own unique identity; starting one never disturbs another. |
| B-31 | S-02.02.04/1c, S-02.02.11/5b, S-02.05.03/1b | Fields accept more text than the order can store (purchase-order line 20 for 10; postal code 40 for 20; country names 30 for 15), so the save fails with a database error. | SelectOrderItems.php:1748,1390; DeliveryDetails.php:1005-1020 | Accept only what can be stored. |
| B-37 | S-02.02.05/3 | After a file upload, the "rows have been added" message counts codes that exist, including rows then refused. | SelectOrderItems.php:33-60 | Count the lines actually added. |
| B-147 | S-02.02.05/4b **[owner's table]** | A line added by upload or by address keeps the item code in the case typed, though the item is matched without regard to case. | includes/SelectOrderItems_IntoCart.php:204-205; SelectOrderItems.php:44-51 | Store the item's own code. |
| B-35 | S-02.02.08/2b **[owner's table]** | One refused (discontinued) item stops the rest of the submission, while every other refusal goes on to the next row. | includes/SelectOrderItems_IntoCart.php:61-64 | Refuse that item and process the rest. |
| B-149 | S-02.02.15/4 | A quick-entry row with a code and no quantity makes the page stop, adding nothing. | SelectOrderItems.php:858-871; includes/SelectOrderItems_IntoCart.php:188-190 | Check the row and tell the person. |
| B-33 | S-02.03.01/4b | The warning "There are no prices set up for <item>" is never reached, so an item with no price goes on at 0 silently. | includes/GetPrice.php:77-111 | Show the warning. |
| B-51 | S-02.03.06/1 | GP % is worked out on the price before discount when a line is added, and on the price after discount on every recalculation (shown only, not stored). | includes/DefineCartClass.php:516-520; SelectOrderItems.php:1056,1077 | Use the after-discount definition throughout. |
| B-39 | S-02.04.02/3 | Credit messages when choosing a customer name the branch instead of the customer. | SelectOrderItems.php:466-507 | Name the customer. |
| B-38 | S-02.04.03/4b **[owner's table]** | After the first credit warning in a submission, later lines are neither checked nor taken off the credit available. | includes/SelectOrderItems_IntoCart.php:188-200 | Check and deduct every line. |
| B-148 | S-02.05.02/3b | The order total is worked out for customers ordering for themselves but never printed. | DeliveryDetails.php:879-929 | Show it. |
| B-25 | S-02.05.08/1c **[owner's table]** | A cash-on-delivery customer's order is placed even when the delivery checks fail. | DeliveryDetails.php:290-326 | Refuse a failed check for every customer. |
| B-40 | S-02.05.13/2b | After placing an order, customers ordering for themselves are offered staff links, though the code's comment says "customer logon's cannot go here"; the test counts permission tokens and customers hold two. | DeliveryDetails.php:549-551; includes/session.php:358-362 | Offer those links to staff only. |
| S-02.07.07 | S-02.07.07/2 | After updating an order, the same staff links are offered to every user, though the placing confirmation limits them to staff. | DeliveryDetails.php:549-550 vs 776-790 | Offer them only to users who may use them. |
| B-43 | S-02.06.02/1b **[owner's table]** | A work order created automatically for a short manufactured item is required by today but starts on the line's due date, so it starts after it is required. | DeliveryDetails.php:455-462 | Start it today and require it by the due date. |
| B-144 | S-02.06.02/4b **[owner's table]** | After an automatic work order for a serialised item, the next serial number skips one number. | DeliveryDetails.php:478-526 | Continue from the last number reserved. |
| B-142 | S-02.07.08/1a **[owner's table]** | A customer committing changes to its own order is always refused, because the update writes an empty packing-slip value the database rejects. | DeliveryDetails.php:716, 1044-1050 | Keep the stored value; the commit succeeds. |
| B-24 | S-02.08.03/4 **[owner's table]** | Turning a quotation into an order (or changing an order) stores the delivery, quote and confirmed dates as 1000-01-01 unless they are typed again (seen on the running application). | DeliveryDetails.php:963-987; includes/DateFunctions.php:391-445 | Show and keep the stored dates. |

#### Finding and reviewing orders

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-56 | S-03.01.04/5; S-03.01.05/3 **[owner's table]** | The order-number and customer-reference searches add up order values without grouping by order: several orders with one reference collapse into one row, and a number matching nothing shows an empty row with 0.00. | SelectSalesOrder.php:737 (the sum), 828-835 (these two searches; grouping is added only for the other filters, at 866) | One row per order; "no orders found" when nothing matches. |
| B-72 | S-03.01.06/4b | "Reset" and "Show All" only reset the form in the browser, so nothing clears a selected customer or item, though server code to do so exists. | SelectSalesOrder.php:590,637; 19-36,433-434 | Let the person clear the customer and item filter. |
| B-160 | S-03.01.07/4 | The item search's on-hand figure counts the stock once per open order line of the item. | SelectSalesOrder.php:1083 | Sum the stock over locations once. |
| B-67 | S-03.01.08/4b | The "Overdue Only" total is labelled as quotations. | SelectSalesOrder.php:1046 | Label it as orders. |
| B-66 | S-03.01.08/5b | The total meant to be hidden from users without token 12 prints as 0.00. | SelectSalesOrder.php:1049 | Hide it like the rows' values. |
| B-58 | S-03.01.09/5 | The order search offers acknowledgement, label and picking-list actions to users who will be refused, while it offers "Place PO" only to those who may use it. | SelectSalesOrder.php:913-917,958-995 vs 927 | Offer only actions the user may perform. |
| B-69 | S-03.02.01/3 **[owner's table]** | The order view applies no salesperson or location restriction, while its sibling lists and packing slips do. | SelectSalesOrder.php:716-720; OrderDetails.php (no check) | Apply the same restriction. |
| B-71 | S-03.02.03/1b, S-03.02.03/3 **[owner's table]** | The invoices listed on the order view are read from the order's editable comment text, so invoices can vanish or be invented. | OrderDetails.php:69-76; SelectOrderItems.php:189 | List the invoices recorded against the order. |
| B-70 | S-03.02.05/1, S-03.02.05/2, S-03.02.05/3 | The order view turns a missing order number into 0 before checking it, so its own message "This page must be called with a sales order number to review" is never reached and an unknown order shows an empty view. | OrderDetails.php:5-12 | Say that a number is needed or that the order was not found. |

#### Results: customer account, ledger and stock

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-161 | S-05.02.01/2, S-05.02.01/3 | Sign-in always sets a current customer (an empty one for staff), so the inquiry's "select a customer" prompt never shows and an empty account appears instead. | CustomerInquiry.php:15-19 | Ask the person to select a customer. |
| B-111 | S-05.02.03/2, S-05.02.03/3 **[owner's table]** | A customer signing in for itself can name another customer in the inquiry's address, see that account, and then act as that customer on later pages. | CustomerInquiry.php:20-24 (vs OrderDetails.php:64) | Show a customer only its own account; its current customer never changes. |
| B-112 | S-05.02.08/2 **[owner's table]** | The allocation-status choice on the customer inquiry is checked and redisplayed but never applied to the list. | CustomerInquiry.php:52-64,194-210 | Apply the choice. |
| S-05.02.10 | S-05.02.10/3b **[owner's table]** | On invoices the GL Entries link sits inside the credit-permission branch, so it needs token 3 as well as token 8, while credit notes and receipts need token 8 only. | CustomerInquiry.php:282-283 (and 374-379) vs 418, 509 | Give the link on invoices by token 8 alone. |
| S-05.02.10 | S-05.02.10/4b | A customer signing in for itself is offered the email link and refused when it follows it, while the same page offers Credit only by permission. | CustomerInquiry.php:282 | Offer only actions the user may perform. |
| B-113 | S-05.02.10/5 **[owner's table]** | The PDF link uses a setting assigned nowhere, so it leads to the main menu for most users. | CustomerInquiry.php:359,397 | Give the PDF to every user offered the link. |
| S-05.02.11 (D-34) | S-05.02.11/4 | Allocation, email and where-allocated links are shown without a permission check, while Credit on the same page is checked. | CustomerInquiry.php:282 | Offer only actions the user may perform. |
| B-162 | S-05.03.04/4 **[owner's table]** | The ledger-transaction view shows control-account rows without the per-account view check it applies to every other row, against its own comment. | GLTransInquiry.php:87,104 vs 133 | Apply the same view rule. |
| B-115 | S-05.04.02/2a, S-05.04.02/3 **[owner's table]**; S-05.04.05/2b | Stock movements first queries the configured factory location (MEL in the seed, not a location) while showing a different location as chosen, and its links carry the factory location. | StockMovements.php:42 | Query, and link, the location shown. |
| B-117 | S-05.04.04/4 | Discounts on sales-invoice and credit-note movements show "%%". | StockMovements.php:189,209 | Show a single "%". |
| B-116 | S-05.04.05/4 **[owner's table]** | The location sent with the request is queried without checking that the user may view it, though the list offers only viewable ones. | StockMovements.php:62 | Refuse a location the user may not view. |

#### Dispatch and invoice

| Bug / story | Rows | The defect | Where | The fix |
|---|---|---|---|---|
| B-87 | S-04.01.03/1 **[owner's table]** | A quotation can be opened for dispatch and invoiced by its number, though every page offers invoicing only for orders. | ConfirmDispatch_Invoice.php:49-98 (vs DeliveryDetails.php:552-566; SelectSalesOrder.php:910-953) | Refuse to open a quotation for dispatch. |
| B-90 | S-04.01.10/3 | The displayed gross adds the freight as formatted text, so 1,000.00 counts as 1 (stored amounts are right). | ConfirmDispatch_Invoice.php:587-595 | Show the true gross. |
| B-172 | S-04.01.12/2 | An order number is remembered before it is looked up, so a later visit with no number shows an empty dispatch form instead of "select an order first". | ConfirmDispatch_Invoice.php:29-46 | Give the "select an order" answer whenever no order is identified. |
| B-89 | S-04.02.03/3 | A non-numeric freight is shown as 0 but kept as typed and used in the sums (inferred: the request then fails). | ConfirmDispatch_Invoice.php:251-253,511-513 | Refuse it with a message. |
| B-84 | S-04.02.03/4 **[owner's table]** | Freight tax rate edits are named from 0 and read back from 1, so they are ignored or applied to the wrong tax. | ConfirmDispatch_Invoice.php:259-260 vs 566 | Apply each edit to its own tax. |
| B-108 | S-04.02.04/3b | The balance action always shows back order after recalculating, so a choice of cancel is lost. | ConfirmDispatch_Invoice.php:1782-1785 | Keep the action chosen. |
| S-04.02.08 | S-04.02.08/3 **[owner's table]** | With "prohibit negative stock" on, each line is checked alone, so the same item on two lines is not added together; the code says so ("sadly this check does not combine quantities"). | ConfirmDispatch_Invoice.php:626 | Check the total per item and location. |
| B-85 | S-04.02.09/4 | The check that the order has not changed takes no lock and runs before the posting transaction, so two submissions at the same moment can both post. | ConfirmDispatch_Invoice.php:711-760 | Make the check and the posting one step; refuse the second. |
| QR-05 (the defect of B-85) | QR-05/1b | The same: the staleness check runs before the transaction with no row lock, so the order can be invoiced twice. | ConfirmDispatch_Invoice.php:711, 713-757, 773 | As B-85, with the same message to the second submission. |
| B-86 | S-04.02.09/5 | The order checked and posted is the last one opened in the session, not necessarily the one in this window. | ConfirmDispatch_Invoice.php:43,787-791 | Post against the order the dispatch was opened for. |
| B-102 | S-04.04.02/4 | The new quantity on hand recorded on a stock movement is read without a lock, so concurrent invoices for the same item and location can record a wrong figure (the location's quantity itself stays right). | ConfirmDispatch_Invoice.php:995-1016 | Read it inside the same locked update. |
| B-88 | S-04.05.07/3 **[owner's table]** | The check that the ledger rows balance runs after the invoice is committed, so an unbalanced invoice stays posted and the success message follows the error. | ConfirmDispatch_Invoice.php:1717-1718; includes/SQL_CommonFunctions.php:345-372 | Do not post an unbalanced invoice; tell the person. |
| B-94 | S-04.06.01/4 **[owner's table]** | Under "cancel the balance", a line with nothing dispatched is cut back but not marked complete, so the order stays open with nothing left. | ConfirmDispatch_Invoice.php:875-878, 935-942 | Mark the line complete. |
| B-109 | S-04.06.02/2 | (From SQL rules.) When the order's comments are empty (NULL), appending the invoice number gives NULL, so the invoice is not noted on the order. | ConfirmDispatch_Invoice.php:786-794 | Note it on empty comments too. |
| B-170 | S-04.06.08/2b | The shipper is taken from a hidden form value and used unchecked, though the page does not offer it for change. | ConfirmDispatch_Invoice.php:248-250,1806 | Take the shipper from the stored order. |

### 4.5 A blind sample for you to mark

**Every row below states what legacy does today.** Twenty rows were drawn at random (Python `random.sample`,
seed `20261214`) from the 668 rows that state what legacy does and are in neither of the two tables above
(defect fixes and the brief's floor items left out). For each, write in the last column what you want the new
application to do: **keep** it exactly as legacy does (and compare it with legacy), **practice** (build it as
accepted practice says, even where that differs), **backlog** (legacy is wrong but leave it, and open a work
item), or **don't care** (how a page looks or behaves; keep it where it costs nothing). After you mark it, only
the rows where your mark differs from the class given will be reported to you, with the reason, to settle.

| # | About | Row | What legacy does today | Your mark |
|---|---|---|---|---|
| 1 | Where a person lands after signing in | S-01.01.10 / 1 | After signing in the person lands on the main menu. | |
| 2 | Who is mailed when a user is locked out | S-01.02.04 / 1 | When a user id is blocked and config.php `$SysAdminEmail` is not empty (seed `admin@example.invalid`), one mail is sent from that address to that address. | |
| 3 | Whether the sign-in page reports the result of sending the lockout mail | S-01.02.04 / 5b | The result message of the send is not shown on the sign-in pages. | |
| 4 | How the browser is told to cache the sign-in form | S-01.03.10 / 2 | The sign-in form is sent with `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache` and an `Expires` date in the past (PHP's session defaults). | |
| 5 | What extra links some users get in the page header | S-01.04.03 / 2 | Users whose role holds more than one token also get a manual link (context help for the page) and the list of their favourite pages (S-01.04.04). | |
| 6 | When a changed password takes effect | S-01.04.11 / 3 | The new password applies from the next sign-in; the current session goes on. | |
| 7 | How long the audit trail is kept | S-01.05.04 / 2 | With `DB_Maintenance` 0 (seed) audit rows are never deleted. | |
| 8 | From which day the earliest dispatch date is counted | S-01.05.10 / 1 | The starting point is the current day before the dispatch cut-off hour and the next day from the cut-off hour on (config `DispatchCutOffTime`, seed 14, so from 14:00). | |
| 9 | How document numbers are given | S-01.05.11 / 1 | Each transaction type has its own counter (`systypes`, e.g. 10 sales invoice, 30 sales order, 40 work order, 39 sales commission accruals); a new transaction takes the counter plus one and the counter is moved on. | |
| 10 | What a quick-entry row carries onto the order line | S-02.02.04 / 4 | The row's quantity, due date and (when offered) purchase-order line reference go with the line. | |
| 11 | What happens when a line takes a customer over the credit limit, under the "warn" setting | S-02.04.03 / 2 | With warn, when credit available is then 0 or less, "The customer account will breach their credit limit" is shown and the line is added. | |
| 12 | The subject of the mail sent when an order raises a work order | S-02.06.03 / 2 | Subject: "New Work Order Number <wo> for <item> x <quantity>". | |
| 13 | Whether a customer can open another customer's order, and what they are told | S-02.07.01 / 4 | A customer-login user may not open another customer's order: "This transaction is addressed to another customer and cannot be displayed for privacy reasons. Please select only transactions relevant to your company". | |
| 14 | Which orders a search by order number lists | S-03.01.04 / 2 | A numeric number lists that order only when it matches the chosen mode (order or quotation) and has an uncompleted line; location, customer, item and due-date filters are ignored. | |
| 15 | What is stored for each invoiced line's stock movement | S-04.04.01 / 1 | For each line with a non-zero dispatch quantity one stock movement of type 10 is stored: item, invoice number, dispatch location, invoice date, user id, customer, branch, accounting period, reference = the order number, quantity = minus the dispatched quantity, discount fraction, standard cost, line narrative. | |
| 16 | Whether stock at a location may go below zero | S-04.04.02 / 2 | The quantity may go below zero unless the negative-stock prohibition is on. | |
| 17 | What the invoice posts to the tax account in the ledger | S-04.05.03 / 3 | For each tax authority whose total (lines and freight) is not zero, that authority's sales-tax account (seed: 2300 for every authority) is credited with -total / rate, unrounded, narrative the customer code. | |
| 18 | Whether an invoice records sales commission | S-04.06.07 / 5 | On the seed every salesperson has commission type 0, so nothing is calculated or written. | |
| 19 | What an audit-trail record holds for an invoice | S-04.06.09 / 1b | Each audit record holds the SQL statement that changed a row; invoices 1 and 2 each added 15 records: the counter, the order header, the receivable, the tax per authority, for the dispatched line the order line, location stock, stock movement, movement tax and sales analysis, the five ledger rows and the balance correction. | |
| 20 | How an invoice adds to the sales-analysis figures | S-04.09.05 / 4 | Sales analysis: invoice 1's record GV / 1 / CUST007 / BR2 / FOOD-0002 / STH / SLS2 / FGOOD is increased, not duplicated, to amount 3485.25, cost 2236.63, quantity 5, discount 0. | |

## 5. What this briefing cannot tell you

Everything above comes from legacy's code, its seed data and its running pages. They show *what* legacy does,
not *why* the organization works this way. These business questions could not be answered from them; each is a
`req:question` item with the assumption the run proceeds on and what would change under the other answer
(the full list of 42 is in `docs/requirements.html`, filter "questions"). The high-priority ones:

| Question | Item | What the run assumes until you answer |
|---|---|---|
| How many failed sign-ins block an account, is the block permanent until an administrator clears it, and are failures counted per account? | Q-01 | Five failures on one account block it until an administrator clears it, counted per account (legacy counts per browser session: a defect, see the owner's table) |
| Which customer credit statuses should stop or warn order entry? | Q-10 | Legacy's rule kept: status 1 refuses, 2 warns, others proceed; with the seed nobody is refused |
| Should an order line keep the list price to four decimals or the price rounded to cents? | Q-11 | The price stored rounded to cents, as legacy stores it, so amounts agree to the cent (the order-entry page can show a total a cent off, walkthrough A step 8) |
| When an existing order is changed, should line changes be saved only when the person commits them? | Q-12 | All changes are saved together when committed (legacy saves each line at once); in the owner's table (S-02.07.02) |
| Should placing an order still create work orders and mail the factory manager when a manufactured item runs short? | Q-13 | Not built in this slice (manufacturing is out of scope). In the seed such an order fails anyway, because the factory location does not exist (B-29); the design will say how the new application answers it |
| Should the outstanding-orders search show by default only orders with a line due today, or every outstanding order? | Q-21 | Legacy's due-date default (today) kept, which hides an order not due today until the dates are widened (walkthrough A, steps 12 and 29–30) |
| May the person dispatching choose the invoice date, and within what limits? | Q-24 | The question's published assumption is a date shown but not editable; the classes go further and fix defect B-15, so the date the person picks is used (owner's table, S-04.02.05). Strike that row to keep legacy's behaviour |
| Which ledger account should receive freight charged on an invoice? | Q-25 | The company's freight account (5600), which the seed's chart of accounts lacks, so an invoice with freight is refused as legacy fails it; compared invoices carry no freight |
| Must the rounding difference of an invoice keep landing on the first ledger row (usually cost of sales)? | Q-27 | Kept exactly as legacy, so the stored ledger matches to the cent |
| Should the credit status "No hold" allow invoicing? | Q-36 | Legacy's rule kept, so the on-hold banner shows for every seeded customer as it does in legacy |
| May sales and dispatch staff see the ledger postings of the invoices they make? | Q-38 | No: only roles with the ledger-inquiry permission (walkthrough A, step 23) |
| Which ledger accounts should each user be able to see in the ledger inquiry? | Q-39 | Legacy's per-user account list kept, so the same rows read "Other GL Accounts" |

Two more questions are not about legacy, but about the new QuickBooks posting, and are yours at the design gate:
how each invoice reaches QuickBooks, and so what QuickBooks posts for cost of sales and inventory (the owner's
known items 3 and 6). The design will set out the options.

## 6. How this briefing was made

- **Requirements:** the code was surveyed into a knowledge base, then 7 epics, 267 stories, 42 business
  questions, 146 suspected bugs and 40 discrepancies were written and published as issues in this repository.
  Every story of the build scope (187) was then read again against the code and the running application:
  65 were changed, 8 split, 14 added and 17 found wrong; the checks that needed data written on legacy were run
  afterwards, one at a time.
- **Classes:** the build scope's 952 criteria and quality requirements were classed twice, separately: first
  by the agent that wrote the requirements (on the session's model, Opus 5.5), then by a second classifier that
  had not seen the requirements' classes, run on Fable 5.2 (the Agent tool's `fable` model option, which this
  run takes to be `claude-fable-5-2`). They agreed on 851 rows; the 101 others were settled by the brief's doubt
  rules, and those that concern data, permissions, what is stored or sent, or structure are in the owner's table
  with both classes shown.
- **Walkthroughs:** written from legacy's pages, with the screenshots taken on the copy you will use.
  A subagent that had seen neither legacy nor its code then followed section 0 and walkthroughs A to F from
  the text alone: 52 of 55 steps matched, none got stuck, and 3 differed (A3: what a search for "Victory
  Products" lists; A7 and A27: the button is "Use Quick Entry"). Those three steps, one smaller wording point
  and the time the data script takes were corrected.
