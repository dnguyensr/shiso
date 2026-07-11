import { describe, expect, it } from 'vitest';
import { sampleCsv, inferAdapter } from './infer.js';
import { parseCsv } from '../importer/parseCsv.js';

describe('sampleCsv', () => {
  it('splits a plain CSV into header + rows with no preamble', () => {
    const s = sampleCsv('Date,Description,Amount\n2024-01-01,COFFEE,-4.50\n2024-01-02,PAY,1000.00\n');
    expect(s.headers).toEqual(['Date', 'Description', 'Amount']);
    expect(s.rows).toHaveLength(2);
    expect(s.skipLines).toBe(0);
  });

  it('skips a leading preamble and finds the real header', () => {
    const csv =
      'Account Activity\nExported 2024-02-01\n\nDate,Description,Amount,Running Bal.\n' +
      '01/15/2024,GROCERY,-40.00,960.00\n';
    const s = sampleCsv(csv);
    expect(s.headers).toEqual(['Date', 'Description', 'Amount', 'Running Bal.']);
    expect(s.skipLines).toBe(3);
    expect(s.rows[0]).toEqual(['01/15/2024', 'GROCERY', '-40.00', '960.00']);
  });
});

describe('inferAdapter', () => {
  it('maps a generic Date/Description/Amount export (ISO dates)', () => {
    const { config, warnings } = inferAdapter(
      ['Date', 'Description', 'Amount'],
      [['2024-01-01', 'COFFEE', '-4.50'], ['2024-01-02', 'PAYCHECK', '1500.00']],
    );
    expect(config.columns.date).toBe('Date');
    expect(config.columns.description).toBe('Description');
    expect(config.amount).toMatchObject({ kind: 'signed', column: 'Amount' });
    expect(config.dateFormat).toBe('YYYY-MM-DD');
    expect(warnings).toHaveLength(0);
  });

  it('maps a Chase credit-card header (MM/DD/YYYY, category hint, memo)', () => {
    const { config } = inferAdapter(
      ['Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount', 'Memo'],
      [['01/02/2024', '01/03/2024', 'SAFEWAY', 'Groceries', 'Sale', '-52.10', '']],
    );
    expect(config.columns.date).toBe('Transaction Date');
    expect(config.columns.description).toBe('Description');
    expect(config.columns.categoryHint).toBe('Category');
    expect(config.columns.memo).toBe('Memo');
    expect(config.amount).toMatchObject({ kind: 'signed', column: 'Amount' });
    expect(config.dateFormat).toBe('MM/DD/YYYY');
  });

  it('detects a debit/credit pair (Citi)', () => {
    const { config } = inferAdapter(
      ['Status', 'Date', 'Description', 'Debit', 'Credit'],
      [['Cleared', '01/05/2024', 'AMAZON', '31.20', ''], ['Cleared', '01/06/2024', 'REFUND', '', '10.00']],
    );
    expect(config.amount).toMatchObject({ kind: 'debitCredit', debitColumn: 'Debit', creditColumn: 'Credit' });
    expect(config.columns.description).toBe('Description');
  });

  it('detects a running balance column (BofA-style)', () => {
    const { config } = inferAdapter(
      ['Date', 'Description', 'Amount', 'Running Bal.'],
      [['01/15/2024', 'GROCERY', '-40.00', '960.00']],
    );
    expect(config.columns.balance).toBe('Running Bal.');
    expect(config.amount).toMatchObject({ kind: 'signed', column: 'Amount' });
  });

  it('picks the numeric column as amount when the header is unhelpful', () => {
    const { config } = inferAdapter(
      ['When', 'What', 'Value'],
      [['2024-01-01', 'COFFEE', '-4.50'], ['2024-01-02', 'LUNCH', '-12.00']],
    );
    expect(config.columns.date).toBe('When');
    expect(config.columns.description).toBe('What');
    expect(config.amount).toMatchObject({ kind: 'signed', column: 'Value' });
    // 'What'/'Value' are not standard names -> flagged for the user to confirm.
    expect(config.dateFormat).toBe('YYYY-MM-DD');
  });

  it('infers European separators from the amount values', () => {
    const { config } = inferAdapter(
      ['Date', 'Description', 'Amount'],
      [['01/02/2024', 'CAFÉ', '-4,50'], ['03/02/2024', 'MARKT', '-1.234,56']],
    );
    expect(config.decimalSeparator).toBe(',');
    expect(config.thousandsSeparator).toBe('.');
  });

  it('produces a config that actually round-trips through parseCsv', () => {
    const csv =
      'Transaction Date,Description,Category,Amount\n' +
      '01/02/2024,SAFEWAY STORE,Groceries,-52.10\n' +
      '01/03/2024,PAYROLL,Income,1500.00\n';
    const s = sampleCsv(csv);
    const { config } = inferAdapter(s.headers, s.rows);
    const { transactions, errors } = parseCsv(csv, config);
    expect(errors).toHaveLength(0);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]).toMatchObject({ postedDate: '2024-01-02', amount: -5210 });
    expect(transactions[1]!.amount).toBe(150000);
  });
});
