import { chinaClock, type Quote } from '../market';
import { calculateClosedCycle } from './closed-positions';
import { holdingCycles } from './cost-history';
import { money, rate } from './money';
import { needsFee } from './round-trip';
import { groupTrips, tripStats } from './trip-analysis';
import type { PositionBook, Trade } from './types';
import { applyTradeCost, positionValue } from './valuation';

const DAY_MS = 86_400_000;
interface DailyPrice {
  tradingDate: string;
  close: number;
}
export interface ProfitSample {
  day: string;
  net: number;
}

export function holdingReport(book: PositionBook, today: string, quote?: Quote) {
  const quoteDay = quote ? chinaClock(quote.at).date : null;
  const cycles = Array.from(holdingCycles(book.trades), (cycle, index) => {
    const settlement = cycle.closed ? calculateClosedCycle(book, cycle.trades) : null;
    const trades = settlement?.trades ?? cycle.trades;
    const start = trades[0].day;
    const last = trades.at(-1)!;
    const end = cycle.closed ? last.day : today;
    const live = quoteDay && quoteDay >= last.day && quoteDay <= today ? quote : undefined;
    const net = settlement?.net ?? positionValue({ ...book, trades }, live, today).floating;
    return {
      ...cycle,
      trades,
      start,
      end,
      net,
      number: index + 1,
      quoteDay: live && !cycle.closed ? quoteDay : null,
      days: 1 + (Date.parse(end) - Date.parse(start)) / DAY_MS,
      opening: trades[0].kind === 'opening',
      fees: settlement?.fees ?? money(trades.reduce((sum, trade) => sum + trade.fee, 0)),
      estimated: settlement?.estimated ?? trades.some(trade => trade.feeSource === 'estimated'),
      pending: !cycle.closed && trades.some(needsFee),
    };
  }).toReversed();
  const total = cycles.some(cycle => cycle.net == null)
    ? null
    : money(cycles.reduce((sum, cycle) => sum + cycle.net!, 0));
  return { cycles, total };
}

export type HoldingRound = ReturnType<typeof holdingReport>['cycles'][number];

function* closingSamples(cycle: HoldingRound, bars: DailyPrice[]) {
  let basis = { quantity: 0, cost: 0 };
  let index = 0;
  for (const bar of bars) {
    const day = bar.tradingDate;
    if (day < cycle.start || day > cycle.end || !(bar.close > 0) || !Number.isFinite(bar.close)) continue;
    while (index < cycle.trades.length && cycle.trades[index].day <= day) {
      basis = applyTradeCost(basis, cycle.trades[index++]);
    }
    // 清仓按实际成交结算，同一天的现价也只保留一次。
    if (!basis.quantity || (day === cycle.quoteDay && cycle.net != null)) continue;
    yield { day, net: money(money(bar.close * basis.quantity) - basis.cost) };
  }
  if (cycle.closed && cycle.net != null) yield { day: cycle.end, net: cycle.net };
  else if (cycle.quoteDay && cycle.net != null) yield { day: cycle.quoteDay, net: cycle.net };
}

function peakInvestment(trades: Trade[]) {
  let basis = { quantity: 0, cost: 0 };
  let peak = 0;
  for (const trade of trades) {
    basis = applyTradeCost(basis, trade);
    peak = Math.max(peak, basis.cost);
  }
  return money(peak);
}

function extremes(points: ProfitSample[], capital: number) {
  if (!points.length) return null;
  let high = points[0],
    low = points[0],
    drawdown = 0;
  for (const point of points) {
    if (point.net > high.net) high = point;
    if (point.net < low.net) low = point;
    // 全轮以最大净投入作固定本金，避免加减仓产生虚假的净值涨跌。
    const change = rate(point.net - high.net, capital + high.net);
    if (change != null) drawdown = Math.min(drawdown, change);
  }
  return { high, low, drawdown: points.length > 1 && capital > 0 ? drawdown : null };
}

export function reviewRound(cycle: HoldingRound, bars: DailyPrice[]) {
  const byDay = new Map(bars.map(bar => [bar.tradingDate, bar]));
  const ordered = Array.from(byDay.values()).toSorted((left, right) =>
    left.tradingDate.localeCompare(right.tradingDate),
  );
  const points = [...closingSamples(cycle, ordered)].toSorted((left, right) =>
    left.day.localeCompare(right.day),
  );
  const range = extremes(points, peakInvestment(cycle.trades));
  return {
    points,
    range,
    giveback: points.length > 1 && range && cycle.net != null ? money(range.high.net - cycle.net) : null,
    buys: cycle.trades.filter(trade => trade.kind === 'buy').length,
    sells: cycle.trades.filter(trade => trade.kind === 'sell').length,
    trips: tripStats(groupTrips(cycle.trades)),
  };
}
