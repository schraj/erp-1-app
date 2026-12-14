// Creates the accounts and the prepared order that the domain briefing's walkthroughs use, on a running copy of
// the legacy application (webERP), through legacy's own pages only, signed in as the seeded user `admin`.
//
//   WALKTHROUGH_PASSWORD   the password every walkthrough account gets (required; 8 to 20 characters).
//                          It is never written to a file, printed or logged.
//   LEGACY_URL             the legacy application (default http://127.0.0.1:18490)
//   LEGACY_ADMIN_PASSWORD  the seeded admin's password (default: the seed's, weberp-admin1)
//
// Run it after a reset of the legacy copy. Run again, it says "already exists" for what is already there.
import { chromium } from 'playwright';

const BASE = (process.env.LEGACY_URL || 'http://127.0.0.1:18490').replace(/\/+$/, '');
const ADMIN_PASSWORD = process.env.LEGACY_ADMIN_PASSWORD || 'weberp-admin1';
const PASSWORD = process.env.WALKTHROUGH_PASSWORD || '';
const COMPANY = 'weberp';

// The customer and branch of the customer-login account and of the prepared order: a customer with no credit
// hold, whose branch is in the California tax group and ships from the Main Warehouse (salesperson SLS4).
const CUSTOMER = { code: 'CUST008', branch: 'MAIN', search: 'Great Holdings', branchName: 'Great Holdings Company - Headquarters' };
const PREPARED_REF = 'erp-1-wt-prepared';
const PREPARED_LINES = [['ELEC-0001', 2], ['OFFC-0001', 3]];

// The salesperson walkthrough needs a salesperson login. Legacy's user page cannot store any seeded salesperson
// (their codes have four characters, the user record keeps three, and the insert fails without a message), so a
// salesperson with a three-character code is created, with one customer of its own and one open order.
const SALESPERSON = { code: 'WT1', name: 'erp-1-wt-salesperson' };
const REP_CUSTOMER = { code: 'ERP1WTF', name: 'erp-1-wt-customer of WT1', branch: 'MAIN', branchName: 'erp-1-wt-branch of WT1' };
const REP_ORDER_REF = 'erp-1-wt-rep-order';
const REP_ORDER_LINES = [['ELEC-0001', 1]];

// Role ids are the seeded security roles (Setup > Role Permissions in legacy).
const USERS = [
  { id: 'erp-1-wt-sales', name: 'Walkthrough sales and dispatch', role: '1', location: 'MAIN' },
  { id: 'erp-1-wt-customer', name: 'Walkthrough customer login', role: '7', location: 'MAIN', cust: CUSTOMER.code, branch: CUSTOMER.branch },
  { id: 'erp-1-wt-arclerk', name: 'Walkthrough AR clerk', role: '5', location: 'MAIN' },
  { id: 'erp-1-wt-accounts', name: 'Walkthrough accountant', role: '6', location: 'MAIN' },
  { id: 'erp-1-wt-stock', name: 'Walkthrough stock administrator', role: '2', location: 'MAIN' },
  { id: 'erp-1-wt-salesrep', name: 'Walkthrough salesperson', role: '1', location: 'MAIN', salesman: SALESPERSON.code },
];

function fail(message) {
  console.error(`create-walkthrough-data: ${message}`);
  process.exit(1);
}

// Legacy itself refuses a password shorter than 5 characters or one that contains the user id, and its form
// takes at most 20 characters; the walkthrough asks for at least 8.
if (PASSWORD.length < 8) fail('set WALKTHROUGH_PASSWORD to a password of at least 8 characters (see README.md).');
if (PASSWORD.length > 20) fail('WALKTHROUGH_PASSWORD must be at most 20 characters: legacy\'s user page takes no more.');
if (USERS.some((u) => PASSWORD.includes(u.id))) fail('WALKTHROUGH_PASSWORD must not contain a user id: legacy refuses that.');
if (/^\s|\s$/.test(PASSWORD)) fail('WALKTHROUGH_PASSWORD must not start or end with a space.');

// The legacy copy answers only on this machine; the browser below resolves no other host.
if (new URL(BASE).hostname !== '127.0.0.1') fail('LEGACY_URL must point at 127.0.0.1 (the legacy copy on this machine).');
const allowedHosts = new Set(['127.0.0.1']);
const foreign = new Set();

// Never let the password reach the terminal, even inside an error message.
const scrub = (text) => String(text).split(PASSWORD).join('***').split(ADMIN_PASSWORD).join('***');

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });

async function newSession() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  // Only the legacy application may be reached: any request to another host is refused and remembered.
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol.startsWith('http') && !allowedHosts.has(url.hostname)) {
      foreign.add(url.hostname);
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  return { context, page };
}

async function go(page, path) {
  await page.goto(BASE + path);
  await page.waitForLoadState('load');
}

async function click(page, locator) {
  // Every button used here submits a form: wait for the page it leads to.
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), locator.click()]);
}

async function signIn(page, user, password) {
  await go(page, '/index.php');
  await page.selectOption('select[name="CompanyNameField"]', COMPANY, { force: true });
  await page.fill('input[name="UserNameEntryField"]', user);
  await page.fill('input[name="Password"]', password);
  await click(page, page.locator('[name="SubmitUser"]'));
  return (await page.locator('input[name="Password"]').count()) === 0;
}

async function cellExists(page, path, text) {
  await go(page, path);
  return (await page.locator('table td').filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) }).count()) > 0;
}

function expectText(text, wanted, what) {
  if (!text.includes(wanted)) fail(`legacy did not create ${what}. The page said:\n${scrub(text.slice(0, 1500))}`);
}

async function createSalesperson(page) {
  if (await cellExists(page, '/SalesPeople.php', SALESPERSON.code)) {
    console.log(`Salesperson ${SALESPERSON.code}: already exists.`);
    return;
  }
  await page.fill('input[name="SalesmanCode"]', SALESPERSON.code);
  await page.fill('input[name="SalesmanName"]', SALESPERSON.name);
  await page.selectOption('select[name="GLAccount"]', '4000');
  await click(page, page.locator('input[name="submit"]'));
  expectText(await page.innerText('body'), 'A new salesperson record has been added', `salesperson ${SALESPERSON.code}`);
  console.log(`Salesperson ${SALESPERSON.code}: created.`);
}

async function createRepCustomer(page) {
  await go(page, `/Customers.php?DebtorNo=${REP_CUSTOMER.code}`);
  if ((await page.locator('input[name="CustName"]').inputValue().catch(() => '')) !== '') {
    console.log(`Customer ${REP_CUSTOMER.code}: already exists.`);
  } else {
    await go(page, '/Customers.php');
    await page.fill('input[name="DebtorNo"]', REP_CUSTOMER.code);
    await page.fill('input[name="CustName"]', REP_CUSTOMER.name);
    await page.fill('input[name="Address1"]', 'erp-1-wt 1 Walkthrough Way');
    await page.selectOption('select[name="SalesType"]', 'EX');
    await page.fill('input[name="CreditLimit"]', '10000');
    await page.selectOption('select[name="PaymentTerms"]', '04');
    await page.selectOption('select[name="HoldReason"]', '0');
    await page.selectOption('select[name="CurrCode"]', 'USD');
    await click(page, page.locator('input[name="submit"][value="Add New Customer"]'));
    console.log(`Customer ${REP_CUSTOMER.code}: created.`);
  }
  if (await cellExists(page, `/CustomerBranches.php?DebtorNo=${REP_CUSTOMER.code}`, REP_CUSTOMER.branch)) {
    console.log(`Branch ${REP_CUSTOMER.code}/${REP_CUSTOMER.branch}: already exists.`);
    return;
  }
  await page.fill('input[name="BranchCode"]', REP_CUSTOMER.branch);
  await page.fill('input[name="BrName"]', REP_CUSTOMER.branchName);
  await page.fill('input[name="ContactName"]', 'erp-1-wt-contact');
  await page.fill('input[name="BrAddress1"]', 'erp-1-wt 1 Walkthrough Way');
  await page.fill('input[name="PhoneNo"]', '555-0199'); // the delivery details page will not submit without one
  await page.selectOption('select[name="Salesman"]', SALESPERSON.code);
  await page.selectOption('select[name="DefaultLocation"]', 'MAIN');
  await page.selectOption('select[name="TaxGroup"]', '2');
  await click(page, page.locator('input[name="submit"]'));
  if (!(await cellExists(page, `/CustomerBranches.php?DebtorNo=${REP_CUSTOMER.code}`, REP_CUSTOMER.branch))) {
    fail(`legacy did not create branch ${REP_CUSTOMER.branch} of ${REP_CUSTOMER.code}.`);
  }
  console.log(`Branch ${REP_CUSTOMER.code}/${REP_CUSTOMER.branch}: created.`);
}

async function createUser(page, u) {
  if (await cellExists(page, '/WWW_Users.php', u.id)) {
    console.log(`User ${u.id}: already exists.`);
    return;
  }
  await page.fill('input[name="UserID"]', u.id);
  await page.fill('input[name="Password"]', PASSWORD);
  await page.fill('input[name="RealName"]', u.name);
  await page.fill('input[name="Email"]', `${u.id}@example.invalid`);
  await page.fill('input[name="Timeout"]', '60');
  await page.selectOption('select[name="Access"]', u.role);
  await page.selectOption('select[name="DefaultLocation"]', u.location);
  await page.fill('input[name="Cust"]', u.cust || '');
  await page.fill('input[name="BranchCode"]', u.branch || '');
  await page.selectOption('select[name="Salesman"]', u.salesman || '');
  await click(page, page.locator('input[name="submit"]'));
  const text = await page.innerText('body');
  if (!text.includes('A new user record has been inserted')) {
    fail(`legacy did not create user ${u.id}. The page said:\n${scrub(text.slice(0, 1500))}`);
  }
  console.log(`User ${u.id}: created.`);
}

// The prepared order is done when the customer's account shows an invoice with its reference.
async function preparedInvoice(page) {
  await go(page, `/CustomerInquiry.php?CustomerID=${CUSTOMER.code}`);
  await page.fill('input[name="TransAfterDate"]', '2026-01-01').catch(() => {});
  const refresh = page.locator('input[name="Refresh Inquiry"], input[type="submit"][value*="Refresh"]');
  if (await refresh.count()) await click(page, refresh.first());
  const row = page.locator('tr').filter({ hasText: PREPARED_REF }).filter({ hasText: 'Invoice' });
  return (await row.count()) > 0 ? (await row.first().innerText()).replace(/\s+/g, ' ').trim() : null;
}

// An order already placed but not yet invoiced (an earlier run stopped half-way) is found by its reference.
async function outstandingOrder(page, ref) {
  await go(page, '/SelectSalesOrder.php');
  await page.fill('input[name="CustomerRef"]', ref);
  await click(page, page.locator('[name="SearchOrders"]'));
  const link = page.locator('a[href*="ConfirmDispatch_Invoice.php?OrderNumber="]');
  if ((await link.count()) === 0) return null;
  return Number(new URL(await link.first().getAttribute('href'), BASE).searchParams.get('OrderNumber'));
}

async function placeOrder(page, search, branchName, lines, ref) {
  await go(page, '/SelectOrderItems.php?NewOrder=Yes');
  await page.fill('input[name="CustKeywords"]', search);
  await click(page, page.locator('[name="SearchCust"]'));
  // When only one branch matches, legacy selects it at once and shows no list to choose from.
  const choice = page.locator(`input[type="submit"][value="${branchName}"]`);
  if (await choice.count()) await click(page, choice.first());
  await click(page, page.locator('[name="QuickEntry"]'));
  for (let n = 0; n < lines.length; n++) {
    await page.fill(`input[name="part_${n + 1}"]`, lines[n][0]);
    await page.fill(`input[name="qty_${n + 1}"]`, String(lines[n][1]));
  }
  await click(page, page.locator('input[name="QuickEntry"]').last());
  await click(page, page.locator('[name="DeliveryDetails"]'));
  await page.waitForURL(/DeliveryDetails/); // order entry passes on to the delivery details page
  await page.waitForLoadState('load');
  await page.fill('input[name="CustRef"]', ref);
  await click(page, page.locator('[name="ProcessOrder"]'));
  const text = await page.innerText('body');
  const m = text.match(/Order Number\s*(\d+)/i);
  if (!m) fail(`legacy did not place the order ${ref}. The page said:\n${scrub(text.slice(0, 1500))}`);
  console.log(`Order ${ref}: order ${m[1]} placed for ${branchName}.`);
  return Number(m[1]);
}

async function invoiceInFull(page, order) {
  await go(page, `/ConfirmDispatch_Invoice.php?OrderNumber=${order}`);
  await click(page, page.locator('[name="ProcessInvoice"]'));
  const text = await page.innerText('body');
  const m = text.match(/Invoice number\s*(\d+)/i);
  if (!m) fail(`legacy did not invoice order ${order}. The page said:\n${scrub(text.slice(0, 1500))}`);
  console.log(`Order ${PREPARED_REF}: order ${order} dispatched and invoiced in full, invoice ${m[1]}.`);
}

let exitCode = 0;
try {
  const { context, page } = await newSession();
  if (!(await signIn(page, 'admin', ADMIN_PASSWORD))) fail(`could not sign in to ${BASE} as admin.`);
  await createSalesperson(page);
  await createRepCustomer(page);
  for (const u of USERS) await createUser(page, u);

  const done = await preparedInvoice(page);
  if (done) {
    console.log(`Order ${PREPARED_REF}: already exists and is invoiced (${done}).`);
  } else {
    const order = (await outstandingOrder(page, PREPARED_REF))
      ?? (await placeOrder(page, CUSTOMER.search, CUSTOMER.branchName, PREPARED_LINES, PREPARED_REF));
    await invoiceInFull(page, order);
  }
  const repOrder = await outstandingOrder(page, REP_ORDER_REF);
  if (repOrder) console.log(`Order ${REP_ORDER_REF}: already exists (order ${repOrder}).`);
  else await placeOrder(page, REP_CUSTOMER.branchName, REP_CUSTOMER.branchName, REP_ORDER_LINES, REP_ORDER_REF);
  await context.close();

  // Each account signs in once, in a session of its own, so a password that does not match shows now.
  for (const u of USERS) {
    const s = await newSession();
    const ok = await signIn(s.page, u.id, PASSWORD);
    await s.context.close();
    if (!ok) {
      exitCode = 1;
      console.error(`User ${u.id}: cannot sign in with WALKTHROUGH_PASSWORD. It was created earlier with another `
        + 'password: reset the legacy copy and run this script again.');
    } else {
      console.log(`User ${u.id}: signs in.`);
    }
  }
} catch (e) {
  exitCode = 1;
  console.error(`create-walkthrough-data: failed: ${scrub(e && e.message ? e.message : e)}`);
} finally {
  await browser.close();
}
if (foreign.size) {
  exitCode = 1;
  console.error(`create-walkthrough-data: legacy pages tried to reach other hosts; all were blocked: ${[...foreign].join(', ')}`);
}
if (exitCode === 0) console.log(`Walkthrough data ready on ${BASE}.`);
process.exit(exitCode);
