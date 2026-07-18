import { describe, it, expect } from 'vitest';
import { parseCsv } from './parseCsv.js';
import { adapterConfigSchema } from '../adapters/types.js';
import { BUILTIN_ADAPTERS } from '../adapters/builtin.js';

const cfg = (id: string) => BUILTIN_ADAPTERS.find((a) => a.id === id)!.config;

describe('parseCsv', () => {
  it('parses a Chase bank export into normalized transactions', () => {
    const csv = [
      'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
      'DEBIT,03/09/2024,SAFEWAY #123,-54.20,ACH_DEBIT,1945.80,',
      'CREDIT,03/11/2024,PAYROLL ACME,2500.00,ACH_CREDIT,4445.80,',
    ].join('\n');

    const { transactions, errors } = parseCsv(csv, cfg('chase-bank'));
    expect(errors).toHaveLength(0);
    expect(transactions).toHaveLength(2);

    const [safeway, payroll] = transactions;
    expect(safeway!.postedDate).toBe('2024-03-09');
    expect(safeway!.amount).toBe(-5420);
    expect(safeway!.description).toContain('SAFEWAY');
    expect(safeway!.balance).toBe(194580);
    expect(payroll!.amount).toBe(250000);
  });

  it('reads the institution category hint on Chase credit exports', () => {
    const csv = [
      'Transaction Date,Post Date,Description,Category,Type,Amount,Memo',
      '03/09/2024,03/10/2024,SAFEWAY #123,Groceries,Sale,-54.20,',
    ].join('\n');
    const { transactions } = parseCsv(csv, cfg('chase-credit'));
    expect(transactions[0]!.categoryHint).toBe('Groceries');
    expect(transactions[0]!.amount).toBe(-5420);
  });

  it('collects unparseable rows as errors instead of dropping them', () => {
    const csv = [
      'Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #',
      'DEBIT,03/09/2024,GOOD ROW,-10.00,ACH_DEBIT,100.00,',
      'DEBIT,BADDATE,BROKEN ROW,-10.00,ACH_DEBIT,90.00,',
    ].join('\n');
    const { transactions, errors } = parseCsv(csv, cfg('chase-bank'));
    expect(transactions).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.reason).toMatch(/date/i);
  });

  it('parses a headerless Wells Fargo export via column indices', () => {
    const csv = [
      '"03/29/2024","-8.63","*","","PURCHASE AUTHORIZED ON 03/28 TRADER JOE\'S"',
      '"03/30/2024","1500.00","*","","DIRECT DEPOSIT ACME PAYROLL"',
    ].join('\n');
    const { transactions, errors } = parseCsv(csv, cfg('wells-fargo'));
    expect(errors).toHaveLength(0);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]!.postedDate).toBe('2024-03-29');
    expect(transactions[0]!.amount).toBe(-863);
    expect(transactions[0]!.description).toContain('TRADER');
    expect(transactions[1]!.amount).toBe(150000);
  });

  it('skips a variable-length preamble via headerContains (Bank of America)', () => {
    const csv = [
      'Description,,Summary Amt.',
      'Beginning balance as of 03/01/2024,,"1,000.00"',
      'Total credits,,"1,500.00"',
      'Total debits,,"-500.00"',
      'Ending balance as of 03/31/2024,,"2,000.00"',
      '',
      'Date,Description,Amount,Running Bal.',
      '03/05/2024,SAFEWAY #123,-54.20,"945.80"',
      '03/06/2024,PAYCHECK,"1,500.00","2,445.80"',
    ].join('\n');
    const { transactions, errors } = parseCsv(csv, cfg('bofa-bank'));
    expect(errors).toHaveLength(0);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]!.amount).toBe(-5420);
    expect(transactions[0]!.balance).toBe(94580);
    expect(transactions[1]!.amount).toBe(150000);
  });

  it('handles Citi debit/credit columns', () => {
    const csv = [
      'Status,Date,Description,Debit,Credit',
      'Cleared,03/09/2024,SAFEWAY #123,54.20,',
      'Cleared,03/11/2024,ONLINE PAYMENT THANK YOU,,200.00',
    ].join('\n');
    const { transactions } = parseCsv(csv, cfg('citi-credit'));
    expect(transactions[0]!.amount).toBe(-5420);
    expect(transactions[1]!.amount).toBe(20000);
  });

  it('skips preamble and reads Amount ($) for Fidelity brokerage', () => {
    const csv = [
      'Brokerage',
      '',
      'Run Date,Account,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Accrued Interest ($),Amount ($),Cash Balance ($),Settlement Date',
      '03/15/2024,Z123,DIVIDEND RECEIVED,ABC,ABC FUND,Cash,0,0,0,0,0,12.34,512.34,03/15/2024',
      '',
      '"The data and information ... disclaimer line"',
    ].join('\n');
    const { transactions } = parseCsv(csv, cfg('fidelity-brokerage'));
    expect(transactions[0]!.postedDate).toBe('2024-03-15');
    expect(transactions[0]!.amount).toBe(1234);
    expect(transactions[0]!.description).toContain('DIVIDEND');
    expect(transactions[0]!.balance).toBe(51234);
  });

  it('captures investment fields on a Schwab brokerage export', () => {
    const csv = [
      '"Transactions as of 03/31/2024"',
      '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
      '"03/18/2024","Buy","xyz","XYZ GROWTH FUND","10","$50.00","$1.25","-$501.25"',
      '"03/15/2024","Cash Dividend","ABC","ABC INDEX FUND","","","","$12.34"',
    ].join('\n');
    const { transactions, errors } = parseCsv(csv, cfg('schwab-brokerage'));
    expect(errors).toHaveLength(0);

    const [buy, div] = transactions;
    expect(buy!.action).toBe('buy');
    expect(buy!.rawAction).toBe('Buy');
    expect(buy!.symbol).toBe('XYZ'); // uppercased
    expect(buy!.quantity).toBe(10_000_000); // 10 shares in micro-shares
    expect(buy!.price).toBe(5000); // $50.00 in cents
    expect(buy!.fees).toBe(125); // $1.25 in cents
    expect(buy!.amount).toBe(-50125);

    // Dividend row: no quantity/price/fees -> those fields stay undefined.
    expect(div!.action).toBe('dividend');
    expect(div!.symbol).toBe('ABC');
    expect(div!.quantity).toBeUndefined();
    expect(div!.price).toBeUndefined();
    expect(div!.fees).toBeUndefined();
  });

  it('captures fractional quantities in micro-shares (Fidelity reinvest)', () => {
    const csv = [
      'Run Date,Account,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Accrued Interest ($),Amount ($),Cash Balance ($),Settlement Date',
      '03/20/2024,Z1,REINVESTMENT,ABC,ABC INDEX FUND,Cash,0.123456,100.00,0,0,0,-12.35,0.00,03/20/2024',
    ].join('\n');
    const { transactions } = parseCsv(csv, cfg('fidelity-brokerage'));
    expect(transactions[0]!.action).toBe('reinvest');
    expect(transactions[0]!.quantity).toBe(123_456); // 0.123456 shares
    expect(transactions[0]!.price).toBe(10000);
  });

  it('rejects lot actions with missing symbols or non-positive/unparseable quantities', () => {
    const csv = [
      '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
      '"03/18/2024","Buy","","NO SYMBOL","10","$50.00","","-$500.00"',
      '"03/19/2024","Sell","","NO SYMBOL","10","$50.00","","$500.00"',
      '"03/20/2024","Buy","ABC","MISSING QTY","","$50.00","","-$500.00"',
      '"03/21/2024","Reinvest","ABC","BAD QTY","not-a-number","$50.00","","-$5.00"',
      '"03/22/2024","Sell","ABC","ZERO QTY","0","$50.00","","$0.00"',
      '"03/23/2024","Sell","ABC","NEGATIVE QTY","-2","$50.00","","$100.00"',
      '"03/24/2024","Cash Dividend","ABC","VALID CASH ROW","","","","$12.34"',
    ].join('\n');

    const { transactions, errors, warnings } = parseCsv(csv, cfg('schwab-brokerage'));
    expect(transactions).toHaveLength(1);
    expect(transactions[0]!.action).toBe('dividend');
    expect(errors).toHaveLength(6);
    expect(errors.map((error) => error.reason)).toEqual([
      expect.stringMatching(/symbol is required/i),
      expect.stringMatching(/symbol is required/i),
      expect.stringMatching(/positive quantity is required/i),
      expect.stringMatching(/quantity is unparseable/i),
      expect.stringMatching(/quantity must be positive/i),
      expect.stringMatching(/quantity must be positive/i),
    ]);
    expect(warnings).toEqual([]);
  });

  it('keeps unknown and unsupported corporate actions visible as warnings', () => {
    const csv = [
      '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
      '"03/18/2024","MERGER EXCHANGE","ABC","UNKNOWN","","","","$0.00"',
      '"03/19/2024","Stock Split","ABC","SPLIT","2","","","$0.00"',
      '"03/20/2024","Journal Shares","XYZ","TRANSFER","5","","","$0.00"',
    ].join('\n');

    const { transactions, errors, warnings } = parseCsv(csv, cfg('schwab-brokerage'));
    expect(errors).toEqual([]);
    expect(transactions.map((transaction) => transaction.action)).toEqual(['other', 'split', 'transfer']);
    expect(warnings.map((warning) => warning.reason)).toEqual([
      expect.stringMatching(/unknown brokerage action/i),
      expect.stringMatching(/split.*not yet supported/i),
      expect.stringMatching(/transfer.*not yet applied/i),
    ]);
  });

  it('turns malformed quoted CSV into a structural row error with the original source line', () => {
    const csv = [
      'Brokerage transaction export',
      '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
      '"03/18/2024","Buy","ABC","unterminated description,10,$50.00,,-$500.00',
    ].join('\n');

    const { transactions, errors } = parseCsv(csv, cfg('schwab-brokerage'));
    expect(transactions).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ sourceLine: 3 });
    expect(errors[0]!.reason).toMatch(/malformed csv.*missingquotes/i);
  });

  it('leaves investment fields undefined for cash adapters', () => {
    const csv = ['Date,Description,Amount', '01/02/2024,COFFEE,-4.50'].join('\n');
    const { transactions } = parseCsv(csv, cfg('amex'));
    const t = transactions[0]!;
    expect(t.action).toBeUndefined();
    expect(t.symbol).toBeUndefined();
    expect(t.quantity).toBeUndefined();
    expect(t.price).toBeUndefined();
  });

  it('handles separate debit/credit columns', () => {
    const config = adapterConfigSchema.parse({
      columns: { date: 'Date', description: 'Description' },
      amount: { kind: 'debitCredit', debitColumn: 'Debit', creditColumn: 'Credit' },
      dateFormat: 'MM/DD/YYYY',
    });
    const csv = ['Date,Description,Debit,Credit', '01/02/2024,COFFEE,4.50,', '01/03/2024,REFUND,,4.50'].join('\n');
    const { transactions } = parseCsv(csv, config);
    expect(transactions[0]!.amount).toBe(-450);
    expect(transactions[1]!.amount).toBe(450);
  });
});
