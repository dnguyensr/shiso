/**
 * Cost-basis engine (brokerage phase, step 3). Pure functions over normalized
 * investment transactions — no DB, no dates library — producing a realized
 * gain/loss report and current open holdings. This is the offline half of the
 * investments phase: realized P/L and holdings quantity/basis are a pure function
 * of the buy/sell history and need no market data.
 *
 * Money is minor units (see money.ts); share quantities are integer micro-shares
 * (QUANTITY_SCALE). The broker's signed cash `amount` is treated as the
 * authoritative cost (buys, negative) / proceeds (sells, positive) — it already
 * nets commissions and fees — so basis never has to trust a separately-reported
 * price × quantity.
 */
import { QUANTITY_SCALE, type Minor } from './money.js';
import type { NormalizedAction } from './adapters/actions.js';

export type CostBasisMethod = 'fifo' | 'lifo' | 'average';

/** The minimal shape the engine needs from a persisted investment transaction. */
export interface InvestmentTxn {
  /** ISO 'YYYY-MM-DD'. */
  date: string;
  action: NormalizedAction;
  /** Security identity (ticker). Rows without a symbol are ignored by the engine. */
  symbol: string;
  /** Share quantity in micro-shares (QUANTITY_SCALE); null/0 for cash-only rows. */
  quantity: number | null;
  /** Signed cash impact in minor units: buys/reinvests negative, sells positive. */
  amount: Minor;
}

/** One lot disposal — the realized-gain unit (mirrors a Form 8949 line). */
export interface RealizedGain {
  symbol: string;
  /** Acquisition date of the consumed lot (the sold date when basis is unknown). */
  acquiredDate: string;
  soldDate: string;
  /** Micro-shares disposed in this slice. */
  quantity: number;
  proceeds: Minor;
  basis: Minor;
  /** proceeds − basis (negative = loss). */
  gain: Minor;
  term: 'short' | 'long';
  /** False when basis was assumed $0 (oversell / unknown-basis transfer-in). */
  basisKnown: boolean;
}

/** A currently-open position with its remaining cost basis. */
export interface Holding {
  symbol: string;
  /** Open micro-shares. */
  quantity: number;
  /** Total remaining cost basis in minor units. */
  basis: Minor;
}

export interface CostBasisResult {
  realized: RealizedGain[];
  holdings: Holding[];
  /** Human-readable notes about rows the engine could not fully account for. */
  warnings: string[];
}

interface Lot {
  date: string;
  qty: number;
  basis: Minor;
}

/** Buys and reinvested dividends open a lot; everything else does not. */
function isOpen(action: NormalizedAction): boolean {
  return action === 'buy' || action === 'reinvest';
}

/** Same-day ordering: opens (rank 0) settle before sells (rank 1) so a buy funds a same-day sell. */
function openRank(action: NormalizedAction): number {
  return isOpen(action) ? 0 : 1;
}

/**
 * Long-term = held more than one year (sale strictly after the one-year
 * anniversary of acquisition). ISO date strings compare lexically, so no date
 * library is needed. (Feb-29 acquisitions are an accepted rounding edge.)
 */
function holdingTerm(acquired: string, sold: string): 'short' | 'long' {
  const [y, m, d] = acquired.split('-');
  const anniversary = `${Number(y) + 1}-${m}-${d}`;
  return sold > anniversary ? 'long' : 'short';
}

interface Slice {
  date: string;
  qty: number;
  basis: Minor;
  basisKnown: boolean;
  proceeds: Minor;
}

/**
 * Split integer `proceeds` across slices in proportion to quantity, giving the
 * last slice the remainder so the parts sum exactly to `proceeds` (no lost cents).
 */
function allocateProceeds(proceeds: Minor, slices: Slice[]): void {
  const totalQty = slices.reduce((s, x) => s + x.qty, 0);
  if (totalQty === 0) return;
  let allocated = 0;
  slices.forEach((s, i) => {
    if (i === slices.length - 1) {
      s.proceeds = proceeds - allocated;
    } else {
      s.proceeds = Math.round((proceeds * s.qty) / totalQty);
      allocated += s.proceeds;
    }
  });
}

function pushRealized(symbol: string, soldDate: string, slices: Slice[], out: RealizedGain[]): void {
  for (const s of slices) {
    out.push({
      symbol,
      acquiredDate: s.date,
      soldDate,
      quantity: s.qty,
      proceeds: s.proceeds,
      basis: s.basis,
      gain: s.proceeds - s.basis,
      term: s.basisKnown ? holdingTerm(s.date, soldDate) : 'short',
      basisKnown: s.basisKnown,
    });
  }
}

/** FIFO/LIFO: consume `q` micro-shares from real lots, taking their own basis. */
function sellLots(
  symbol: string,
  t: InvestmentTxn,
  q: number,
  lots: Lot[],
  fromEnd: boolean,
  realized: RealizedGain[],
  warnings: string[],
): void {
  const slices: Slice[] = [];
  let remaining = q;
  while (remaining > 0 && lots.length > 0) {
    const idx = fromEnd ? lots.length - 1 : 0;
    const lot = lots[idx]!;
    const take = Math.min(lot.qty, remaining);
    // Fully consuming a lot takes its exact remaining basis (avoids rounding drift).
    const basisTake = take === lot.qty ? lot.basis : Math.round((lot.basis * take) / lot.qty);
    slices.push({ date: lot.date, qty: take, basis: basisTake, basisKnown: true, proceeds: 0 });
    lot.qty -= take;
    lot.basis -= basisTake;
    remaining -= take;
    if (lot.qty === 0) lots.splice(idx, 1);
  }
  if (remaining > 0) {
    slices.push({ date: t.date, qty: remaining, basis: 0, basisKnown: false, proceeds: 0 });
    warnings.push(
      `${symbol}: sold ${remaining / QUANTITY_SCALE} more shares than held on ${t.date}; assumed $0 cost basis.`,
    );
  }
  allocateProceeds(t.amount, slices);
  pushRealized(symbol, t.date, slices, realized);
}

/**
 * Compute realized gains and current holdings from an investment-transaction
 * history. Transactions may span multiple securities and arrive in any order;
 * each security is processed independently, chronologically (opens before sells
 * on the same day).
 */
export function computeCostBasis(txns: InvestmentTxn[], method: CostBasisMethod = 'fifo'): CostBasisResult {
  const realized: RealizedGain[] = [];
  const holdings: Holding[] = [];
  const warnings: string[] = [];

  const bySymbol = new Map<string, InvestmentTxn[]>();
  for (const t of txns) {
    if (!t.symbol) continue;
    const arr = bySymbol.get(t.symbol);
    if (arr) arr.push(t);
    else bySymbol.set(t.symbol, [t]);
  }

  for (const [symbol, rows] of bySymbol) {
    const sorted = [...rows].sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return openRank(a.action) - openRank(b.action);
    });

    if (method === 'average') {
      averageSymbol(symbol, sorted, realized, holdings, warnings);
      continue;
    }

    const lots: Lot[] = [];
    for (const t of sorted) {
      const qty = t.quantity ?? 0;
      if (isOpen(t.action)) {
        if (qty > 0) lots.push({ date: t.date, qty, basis: Math.abs(t.amount) });
      } else if (t.action === 'sell') {
        if (qty > 0) sellLots(symbol, t, qty, lots, method === 'lifo', realized, warnings);
      } else if (qty > 0) {
        warnings.push(
          `${symbol}: ${t.action} on ${t.date} carries ${qty / QUANTITY_SCALE} shares; not applied to lots (share transfers and splits are not yet supported).`,
        );
      }
    }

    const openQty = lots.reduce((s, l) => s + l.qty, 0);
    const openBasis = lots.reduce((s, l) => s + l.basis, 0);
    if (openQty > 0) holdings.push({ symbol, quantity: openQty, basis: openBasis });
  }

  return { realized, holdings, warnings };
}

/**
 * Average-cost path: shares share one pooled per-share basis, while holding
 * period is still determined against the oldest acquisition dates (FIFO), which
 * is how the IRS average-cost method treats mutual-fund shares.
 */
function averageSymbol(
  symbol: string,
  sorted: InvestmentTxn[],
  realized: RealizedGain[],
  holdings: Holding[],
  warnings: string[],
): void {
  let poolQty = 0;
  let poolBasis = 0;
  const dateQ: { date: string; qty: number }[] = [];

  for (const t of sorted) {
    const qty = t.quantity ?? 0;
    if (isOpen(t.action)) {
      if (qty > 0) {
        poolQty += qty;
        poolBasis += Math.abs(t.amount);
        dateQ.push({ date: t.date, qty });
      }
      continue;
    }
    if (t.action === 'sell') {
      if (qty <= 0) continue;
      const avgPerShare = poolQty > 0 ? poolBasis / poolQty : 0;
      const slices: Slice[] = [];
      let remaining = qty;
      while (remaining > 0 && dateQ.length > 0) {
        const head = dateQ[0]!;
        const take = Math.min(head.qty, remaining);
        slices.push({ date: head.date, qty: take, basis: Math.round(avgPerShare * take), basisKnown: true, proceeds: 0 });
        head.qty -= take;
        remaining -= take;
        if (head.qty === 0) dateQ.shift();
      }
      if (remaining > 0) {
        slices.push({ date: t.date, qty: remaining, basis: 0, basisKnown: false, proceeds: 0 });
        warnings.push(
          `${symbol}: sold ${remaining / QUANTITY_SCALE} more shares than held on ${t.date}; assumed $0 cost basis.`,
        );
      }
      const consumedBasis = slices.reduce((s, x) => s + x.basis, 0);
      poolQty -= qty - remaining;
      poolBasis = poolQty <= 0 ? 0 : poolBasis - consumedBasis;
      allocateProceeds(t.amount, slices);
      pushRealized(symbol, t.date, slices, realized);
    } else if (qty > 0) {
      warnings.push(
        `${symbol}: ${t.action} on ${t.date} carries ${qty / QUANTITY_SCALE} shares; not applied to lots (share transfers and splits are not yet supported).`,
      );
    }
  }

  if (poolQty > 0) holdings.push({ symbol, quantity: poolQty, basis: poolBasis });
}

export interface InvestmentIncome {
  /** Cash dividends received (positive minor units). */
  dividends: Minor;
  /** Interest received (positive minor units). */
  interest: Minor;
  /** Fees paid, as a positive magnitude (minor units). */
  fees: Minor;
}

/**
 * Sum investment income by kind. Reinvested dividends are treated as purchases
 * (they open lots), not counted here, to avoid double-counting when the export
 * also carries a separate cash-dividend line.
 */
export function investmentIncome(txns: InvestmentTxn[]): InvestmentIncome {
  let dividends = 0;
  let interest = 0;
  let fees = 0;
  for (const t of txns) {
    if (t.action === 'dividend') dividends += t.amount;
    else if (t.action === 'interest') interest += t.amount;
    else if (t.action === 'fee') fees += Math.abs(t.amount);
  }
  return { dividends, interest, fees };
}
