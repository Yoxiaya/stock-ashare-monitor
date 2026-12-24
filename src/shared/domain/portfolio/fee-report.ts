import type { PositionBook, Trade } from './types';
import { money, rate } from './money';
import { needsFee, roundTrips } from './round-trip';

export interface FeeRange {
  start: string;
  end: string;
}

export function feeStatus(trade: Trade) {
  if (needsFee(trade)) return 'pending';
  return trade.feeSource ?? 'legacy';
}

export function feeTrades(book: PositionBook, range: FeeRange) {
  return book.trades.filter(
    trade => trade.kind !== 'opening' && trade.day >= range.start && trade.day <= range.end,
  );
}

function sumFees(trades: Trade[], value: (trade: Trade) => number) {
  return money(trades.reduce((total, trade) => total + value(trade), 0));
}

export function feeTotals(trades: Trade[]) {
  const estimated = trades.filter(trade => feeStatus(trade) === 'estimated');
  const confirmed = trades.filter(trade => feeStatus(trade) === 'confirmed');
  const legacy = trades.filter(trade => feeStatus(trade) === 'legacy');
  return {
    count: trades.length,
    turnover: sumFees(trades, t => t.price * t.quantity),
    total: sumFees(trades, t => t.fee),
    buy: sumFees(trades, t => (t.kind === 'buy' ? t.fee : 0)),
    sell: sumFees(trades, t => (t.kind === 'sell' ? t.fee : 0)),
    pending: trades.filter(needsFee).length,
    estimated: sumFees(estimated, t => t.fee),
    estimatedCount: estimated.length,
    confirmed: sumFees(confirmed, t => t.fee),
    confirmedCount: confirmed.length,
    legacy: sumFees(legacy, t => t.fee),
    legacyCount: legacy.length,
    commission: sumFees(estimated, t => t.feeBreakdown?.commission ?? 0),
    stampDuty: sumFees(estimated, t => t.feeBreakdown?.stampDuty ?? 0),
    transfer: sumFees(estimated, t => t.feeBreakdown?.transfer ?? 0),
    unallocated: sumFees(trades, t => (t.feeBreakdown ? 0 : t.fee)),
  };
}

function summarizeTrips(books: PositionBook[]) {
  const trips = books.flatMap(book => Array.from(roundTrips(book).values()));
  const gross = money(trips.reduce((sum, trip) => sum + trip.gross, 0));
  const fees = money(trips.reduce((sum, trip) => sum + trip.fees, 0));
  const net = money(trips.reduce((sum, trip) => sum + trip.net, 0));
  return {
    gross,
    fees,
    net,
    ratio: rate(fees, gross),
    pending: trips.some(trip => trip.pending),
    hasTrips: trips.length > 0,
  };
}

export function feeReport(books: PositionBook[], range: FeeRange) {
  const selected = books
    .map(book => ({ ...book, trades: feeTrades(book, range) }))
    .filter(book => book.trades.length);
  const stocks = selected
    .map(({ symbol, name, trades }) => ({
      symbol,
      name,
      count: trades.length,
      total: sumFees(trades, trade => trade.fee),
    }))
    .toSorted((a, b) => b.total - a.total || a.symbol.localeCompare(b.symbol));
  return {
    totals: feeTotals(selected.flatMap(book => book.trades)),
    stocks,
    trips: summarizeTrips(selected),
  };
}
export type FeeReport = ReturnType<typeof feeReport>;
