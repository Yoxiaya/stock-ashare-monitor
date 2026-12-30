import { isExchangeFund } from '../market';
import { estimateTradeFee } from './fees';
import { money, rate } from './money';
import { needsFee } from './round-trip';
import type { PositionBook, Trade } from './types';
import { applyTradeCost } from './valuation';
import { holdingCycles } from './cost-history';

const DAY_MS = 86_400_000;

function closingTrade(trade: Trade, isFund: boolean) {
  const pending = needsFee(trade);
  const fee = pending ? estimateTradeFee({ ...trade, isFund }) : trade.fee;
  if (fee == null) throw new Error('无法估算清仓费用，请核对成交价格与数量。');
  return { ...trade, fee, estimated: pending || trade.feeSource === 'estimated' };
}

export function calculateClosedCycle(book: PositionBook, entries: Trade[]) {
  const trades = entries.map(trade => closingTrade(trade, isExchangeFund(book.symbol)));
  const first = trades[0];
  const last = trades[trades.length - 1];
  let basis = { quantity: 0, cost: 0 };
  let peak = 0,
    bought = 0,
    sold = 0,
    fees = 0;
  for (const trade of trades) {
    const turnover = trade.price * trade.quantity;
    if (trade.kind === 'sell') sold += turnover;
    else bought += turnover;
    fees += trade.fee;
    basis = applyTradeCost(basis, trade);
    peak = Math.max(peak, basis.cost);
  }
  // 清仓时持仓成本会归零，整轮盈亏需要从实际现金流结算。
  const net = money(sold - bought - fees);
  return {
    id: last.id,
    symbol: book.symbol,
    name: book.name || book.symbol,
    start: first.day,
    end: last.day,
    at: last.at,
    opening: first.kind === 'opening',
    days: 1 + (Date.parse(last.day) - Date.parse(first.day)) / DAY_MS,
    trades,
    bought: money(bought),
    sold: money(sold),
    fees: money(fees),
    estimated: trades.some(trade => trade.estimated),
    net,
    peak: money(peak),
    returnPct: rate(net, money(peak)),
  };
}

export type ClosedCycle = ReturnType<typeof calculateClosedCycle>;

// 流水已按成交顺序保存。同日清仓后再次买入也要另起一轮。
function* closedCycles(book: PositionBook, since: string, until: string) {
  for (const cycle of holdingCycles(book.trades)) {
    const day = cycle.trades[cycle.trades.length - 1].day;
    if (cycle.closed && day >= since && day <= until) yield calculateClosedCycle(book, cycle.trades);
  }
}

export function closedTotals(cycles: ClosedCycle[]) {
  const net = money(cycles.reduce((sum, cycle) => sum + cycle.net, 0));
  const peak = money(cycles.reduce((sum, cycle) => sum + cycle.peak, 0));
  const wins = cycles.filter(cycle => cycle.net > 0).length;
  const losses = cycles.filter(cycle => cycle.net < 0).length;
  return {
    net,
    peak,
    returnPct: rate(net, peak),
    wins,
    losses,
    count: cycles.length,
    winRate: rate(wins, cycles.length),
    estimated: cycles.some(cycle => cycle.estimated),
    fees: money(cycles.reduce((sum, cycle) => sum + cycle.fees, 0)),
  };
}

export function closedReport(books: PositionBook[], since: string, until: string) {
  const stocks = books
    .flatMap(book => {
      const cycles = [...closedCycles(book, since, until)].toReversed();
      if (!cycles.length) return [];
      const { symbol, name, at, end } = cycles[0];
      return [{ id: symbol, symbol, name, at, end, cycles, ...closedTotals(cycles) }];
    })
    .toSorted((left, right) => right.at - left.at);
  const cycles = stocks.flatMap(stock => stock.cycles).toSorted((left, right) => right.at - left.at);
  return { cycles, stocks, totals: closedTotals(cycles) };
}
export type ClosedStock = ReturnType<typeof closedReport>['stocks'][number];
