import { describe, it, expect } from 'vitest';
import { parsePositions } from './parsePositions.js';
import { positionsAdapterConfigSchema, BUILTIN_POSITIONS_ADAPTERS } from '../adapters/positions.js';

const cfg = (id: string) => BUILTIN_POSITIONS_ADAPTERS.find((a) => a.id === id)!.config;

describe('parsePositions', () => {
  it('parses a Fidelity positions export into normalized holdings', () => {
    const csv = [
      "Account Number,Account Name,Symbol,Description,Quantity,Last Price,Last Price Change,Current Value,Today's Gain/Loss Dollar,Today's Gain/Loss Percent,Total Gain/Loss Dollar,Total Gain/Loss Percent,Percent Of Account,Cost Basis Total,Average Cost Basis,Type",
      'Z1,Individual,ABC,ABC INDEX FUND,15.000,$52.10,+$0.30,$781.50,+$4.50,+0.58%,+$31.50,+4.20%,60.42%,$750.00,$50.00,Cash',
      'Z1,Individual,XYZ,XYZ GROWTH FUND ETF,5.000,$60.00,-$0.50,$300.00,-$2.50,-0.83%,-$50.00,-14.28%,23.19%,$350.00,$70.00,Cash',
      '',
      '"Pending Activity",,,,,,,,,,,,,,,',
      '"The data and information in this spreadsheet is provided ... disclaimer."',
    ].join('\n');

    const { holdings, errors, skipped } = parsePositions(csv, cfg('fidelity-positions'));
    expect(errors).toHaveLength(0);
    expect(holdings).toHaveLength(2);
    expect(skipped).toBe(2); // Pending Activity + disclaimer line

    const [abc, xyz] = holdings;
    expect(abc!.symbol).toBe('ABC');
    expect(abc!.name).toBe('ABC INDEX FUND');
    expect(abc!.quantity).toBe(15_000_000); // 15 shares in micro-shares
    expect(abc!.price).toBe(5210); // $52.10 in cents
    expect(abc!.marketValue).toBe(78150); // $781.50
    expect(abc!.costBasisTotal).toBe(75000); // $750.00
    expect(xyz!.symbol).toBe('XYZ');
    expect(xyz!.costBasisTotal).toBe(35000);
  });

  it('strips the Schwab banner and skips cash/total footer rows', () => {
    const csv = [
      '"Positions for account Individual ...456 as of 12:00 PM ET, 03/31/2024"',
      '"Symbol","Description","Qty (Quantity)","Price","Price Chng % (Price Change %)","Price Chng $ (Price Change $)","Mkt Val (Market Value)","Cost Basis","Gain $ (Gain/Loss $)","Gain % (Gain/Loss %)","% of Acct (% of Account)","Security Type"',
      '"ABC","ABC INDEX FUND","15","$52.10","0.58%","+$0.30","$781.50","$750.00","+$31.50","+4.2%","60.42%","ETFs & Closed End Funds"',
      '"XYZ","XYZ GROWTH FUND ETF","5","$60.00","-0.83%","-$0.50","$300.00","$350.00","-$50.00","-14.28%","23.19%","ETFs & Closed End Funds"',
      '"Cash & Cash Investments","--","--","--","--","--","$212.34","--","--","--","16.41%","Cash and Money Market"',
      '"Account Total","","","","","","$1,293.84","$1,312.34","-$18.50","-1.41%","100%","--"',
    ].join('\n');

    const { holdings, errors, skipped, cashValue, accountTotal } = parsePositions(
      csv,
      cfg('schwab-positions'),
    );
    expect(errors).toHaveLength(0);
    expect(holdings.map((h) => h.symbol)).toEqual(['ABC', 'XYZ']);
    expect(skipped).toBe(2); // Cash & Cash Investments + Account Total
    expect(cashValue).toBe(21_234);
    expect(accountTotal).toBe(129_384);
    expect(holdings[0]!.marketValue).toBe(78150);
    expect(holdings[0]!.costBasisTotal).toBe(75000);
  });

  it('uppercases symbols and captures fractional quantities in micro-shares', () => {
    const csv = [
      'Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total',
      'fdrxx,MONEY MARKET,212.345678,$1.00,$212.35,$212.35',
    ].join('\n');
    const { holdings } = parsePositions(csv, cfg('fidelity-positions'));
    expect(holdings[0]!.symbol).toBe('FDRXX');
    expect(holdings[0]!.quantity).toBe(212_345_678); // 212.345678 shares
  });

  it('surfaces a real ticker with an unparseable quantity as an error', () => {
    const csv = [
      'Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total',
      'ABC,ABC INDEX FUND,15,$52.10,$781.50,$750.00',
      'XYZ,XYZ GROWTH FUND,,$60.00,$300.00,$350.00',
    ].join('\n');
    const { holdings, errors, skipped } = parsePositions(csv, cfg('fidelity-positions'));
    expect(holdings).toHaveLength(1);
    expect(skipped).toBe(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.reason).toMatch(/quantity/i);
  });

  it('leaves optional fields undefined when their columns are absent', () => {
    const config = positionsAdapterConfigSchema.parse({
      columns: { symbol: 'Symbol', quantity: 'Qty' },
    });
    const csv = ['Symbol,Qty', 'ABC,10'].join('\n');
    const { holdings } = parsePositions(csv, config);
    expect(holdings[0]!.quantity).toBe(10_000_000);
    expect(holdings[0]!.name).toBeUndefined();
    expect(holdings[0]!.price).toBeUndefined();
    expect(holdings[0]!.marketValue).toBeUndefined();
    expect(holdings[0]!.costBasisTotal).toBeUndefined();
  });
});
