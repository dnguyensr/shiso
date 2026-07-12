import { adapterConfigSchema, type InstitutionAdapter } from './types.js';

/**
 * Built-in adapters for common US institution CSV exports. Column names are
 * matched against the CSV header (case-insensitive); headerless exports (Wells
 * Fargo) use 0-based column indices. Formats were derived from public
 * documentation and real sample files — see README/adapter docs for sources.
 * Users can clone and edit any of these in-app when their export differs.
 */

function adapter(id: string, name: string, config: unknown): InstitutionAdapter {
  return { id, name, builtin: true, config: adapterConfigSchema.parse(config) };
}

/* ------------------------------------------------------------------ generic */

const generic = adapter('generic', 'Generic (Date, Description, Amount)', {
  columns: { date: 'Date', description: 'Description' },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'YYYY-MM-DD',
});

const genericDebitCredit = adapter('generic-debit-credit', 'Generic (Debit / Credit columns)', {
  columns: { date: 'Date', description: 'Description' },
  amount: { kind: 'debitCredit', debitColumn: 'Debit', creditColumn: 'Credit' },
  dateFormat: 'MM/DD/YYYY',
});

/* -------------------------------------------------------------------- Chase */

// Bank (checking/savings): Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
const chaseBank = adapter('chase-bank', 'Chase — Checking / Savings', {
  columns: {
    date: 'Posting Date',
    description: 'Description',
    memo: 'Type',
    balance: 'Balance',
  },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
});

// Credit card: Transaction Date,Post Date,Description,Category,Type,Amount,Memo
const chaseCredit = adapter('chase-credit', 'Chase — Credit Card', {
  columns: {
    date: 'Transaction Date',
    description: 'Description',
    memo: 'Memo',
    categoryHint: 'Category',
  },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
});

/* --------------------------------------------------------- American Express */

// Amex shows charges as positive numbers, so invert to make spending negative.
const amex = adapter('amex', 'American Express', {
  columns: { date: 'Date', description: 'Description' },
  amount: { kind: 'signed', column: 'Amount', invert: true },
  dateFormat: 'MM/DD/YYYY',
});

/* ---------------------------------------------------------- Bank of America */

// Checking/savings download prepends a summary preamble, then the real header:
//   Date,Description,Amount,Running Bal.
const bofaBank = adapter('bofa-bank', 'Bank of America — Checking / Savings', {
  columns: {
    date: 'Date',
    description: 'Description',
    balance: 'Running Bal.',
  },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
  headerContains: 'Running Bal',
});

// Credit card: Posted Date,Reference Number,Payee,Address,Amount
const bofaCredit = adapter('bofa-credit', 'Bank of America — Credit Card', {
  columns: {
    date: 'Posted Date',
    description: 'Payee',
    externalId: 'Reference Number',
  },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
});

/* --------------------------------------------------------------- Wells Fargo */

// No header row. Columns (0-based): 0=Date, 1=Amount(signed), 2="*", 3=check#, 4=Description
const wellsFargo = adapter('wells-fargo', 'Wells Fargo — Checking / Savings / Credit', {
  columns: { date: '0', description: '4' },
  amount: { kind: 'signed', column: '1' },
  dateFormat: 'MM/DD/YYYY',
  hasHeader: false,
});

/* --------------------------------------------------------------------- Citi */

// Credit card: Status,Date,Description,Debit,Credit (charges in Debit, payments in Credit)
const citi = adapter('citi-credit', 'Citi — Credit Card', {
  columns: { date: 'Date', description: 'Description' },
  amount: { kind: 'debitCredit', debitColumn: 'Debit', creditColumn: 'Credit', debitIsNegative: true },
  dateFormat: 'MM/DD/YYYY',
});

/* ------------------------------------------------------------ Charles Schwab */

// Brokerage: preamble line, then header
//   "Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"
const schwabBrokerage = adapter('schwab-brokerage', 'Charles Schwab — Brokerage', {
  columns: {
    date: 'Date',
    description: 'Action',
    memo: 'Description',
    action: 'Action',
    symbol: 'Symbol',
    quantity: 'Quantity',
    price: 'Price',
    fees: 'Fees & Comm',
  },
  amount: { kind: 'signed', column: 'Amount' },
  dateFormat: 'MM/DD/YYYY',
  headerContains: '"Action"',
});

/* ------------------------------------------------------------------ Fidelity */

// Brokerage history: preamble lines, then header (Amount ($) is the cash impact):
//   Run Date,Account,Action,Symbol,Description,Type,Quantity,Price ($),...,Amount ($),Cash Balance ($),Settlement Date
// `fees` maps Fidelity's "Fees ($)" only; a separate "Commission ($)" column
// exists but is typically 0, and "Amount ($)" already nets both out, so fees
// here are informational for the ledger, not load-bearing for cost basis.
const fidelityBrokerage = adapter('fidelity-brokerage', 'Fidelity — Brokerage', {
  columns: {
    date: 'Run Date',
    description: 'Action',
    balance: 'Cash Balance ($)',
    action: 'Action',
    symbol: 'Symbol',
    quantity: 'Quantity',
    price: 'Price ($)',
    fees: 'Fees ($)',
  },
  amount: { kind: 'signed', column: 'Amount ($)' },
  dateFormat: 'MM/DD/YYYY',
  headerContains: 'Run Date',
});

export const BUILTIN_ADAPTERS: InstitutionAdapter[] = [
  generic,
  genericDebitCredit,
  chaseBank,
  chaseCredit,
  amex,
  bofaBank,
  bofaCredit,
  wellsFargo,
  citi,
  schwabBrokerage,
  fidelityBrokerage,
];
