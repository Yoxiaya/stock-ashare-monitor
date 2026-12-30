import type { DailyProfit } from './daily-profit';
import { feeTotals, feeTrades, type FeeRange } from './fee-report';
import { money, rate } from './money';
import { groupTrips, tripStats } from './trip-analysis';
import type { PositionBook, Trade } from './types';

type TripGroups = ReturnType<typeof groupTrips>;
function indexByDay<T extends { day: string }>(rows: T[]) {
  const days = new Map<string, T[]>();
  for (const row of rows) days.set(row.day, [...(days.get(row.day) ?? []), row]);
  return days;
}

function buildCurve(records: DailyProfit[], trades: Trade[], groups: TripGroups) {
  const byDay = indexByDay(trades);
  const trips = indexByDay(groups);
  let total = 0;
  return records.map(record => {
    total = money(total + record.daily);
    const fees = feeTotals(byDay.get(record.day) ?? []);
    const trip = tripStats(trips.get(record.day) ?? []);
    return {
      ...record,
      total,
      fees: fees.total,
      net: trip.net,
      approximate: trip.approximate || fees.pending > 0 || fees.estimatedCount > 0,
    };
  });
}
export type ProfitPoint = ReturnType<typeof buildCurve>[number];

function summarizeDays(points: ProfitPoint[]) {
  let peak = 0,
    drawdown = 0,
    positive = 0,
    negative = 0,
    longestWin = 0,
    longestLoss = 0;
  let best: ProfitPoint | undefined, worst: ProfitPoint | undefined;
  for (const point of points) {
    peak = Math.max(peak, point.total);
    drawdown = Math.min(drawdown, point.total - peak);
    positive = point.daily > 0 ? positive + 1 : 0;
    negative = point.daily < 0 ? negative + 1 : 0;
    longestWin = Math.max(longestWin, positive);
    longestLoss = Math.max(longestLoss, negative);
    if (point.daily > (best?.daily ?? 0)) best = point;
    if (point.daily < (worst?.daily ?? 0)) worst = point;
  }
  const wins = points.filter(point => point.daily > 0).length;
  const losses = points.filter(point => point.daily < 0).length;
  const total = points.at(-1)?.total ?? null;
  return {
    total,
    wins,
    losses,
    flat: points.length - wins - losses,
    winRate: rate(wins, wins + losses),
    average: total === null ? null : money(total / points.length),
    best,
    worst,
    longestWin,
    longestLoss,
    drawdown: points.length ? money(drawdown) : null,
    estimates: points.filter(point => !point.closed || point.approximate).length,
  };
}

function rankStocks(records: DailyProfit[], books: (PositionBook & { groups: TripGroups })[]) {
  const rows = new Map<string, { name: string; daily: number }>();
  for (const record of records) {
    for (const { symbol, name, daily } of record.items) {
      rows.set(symbol, { name, daily: money((rows.get(symbol)?.daily ?? 0) + daily) });
    }
  }
  const traded = new Map(books.map(book => [book.symbol, book]));
  const symbols = new Set([...rows.keys(), ...traded.keys()]);
  return Array.from(symbols, symbol => {
    const book = traded.get(symbol);
    const trades = book?.trades ?? [];
    const fees = feeTotals(trades);
    const contribution = rows.get(symbol);
    const trips = tripStats(book?.groups ?? []);
    return {
      symbol,
      name: book?.name || contribution?.name || symbol,
      daily: contribution?.daily ?? null,
      fees: fees.total,
      count: fees.count,
      net: trips.net,
    };
  });
}
export type RankedStock = ReturnType<typeof rankStocks>[number];

function stockRecords(records: DailyProfit[], symbol: string) {
  return records.flatMap(record => {
    const item = record.items.find(item => item.symbol === symbol);
    // 个股快照没有保存收益率分母，不能沿用组合的收益率。
    return item ? [{ ...record, items: [item], daily: item.daily, pct: null }] : [];
  });
}

export function analyzeProfit(
  profits: Record<string, DailyProfit>,
  positions: PositionBook[],
  range: FeeRange,
  symbol = '',
) {
  const records = Object.values(profits)
    .filter(({ day }) => day >= range.start && day <= range.end)
    .toSorted((left, right) => left.day.localeCompare(right.day));
  const books = positions
    .map(book => ({ ...book, trades: feeTrades(book, range).toSorted((left, right) => left.at - right.at) }))
    .filter(book => book.trades.length)
    .map(book => ({ ...book, groups: groupTrips(book.trades) }));
  const selected = symbol ? books.filter(book => book.symbol === symbol) : books;
  const trades = selected.flatMap(book => book.trades).toSorted((left, right) => right.at - left.at);
  const groups = selected.flatMap(book => book.groups);
  const points = buildCurve(symbol ? stockRecords(records, symbol) : records, trades, groups);
  return {
    points,
    summary: summarizeDays(points),
    stocks: rankStocks(records, books),
    trades,
    fees: feeTotals(trades),
    buy: feeTotals(trades.filter(trade => trade.kind === 'buy')),
    sell: feeTotals(trades.filter(trade => trade.kind === 'sell')),
    trips: tripStats(groups),
    forward: tripStats(groups.filter(group => group.direction === 'forward')),
    reverse: tripStats(groups.filter(group => group.direction === 'reverse')),
  };
}
export type ProfitReport = ReturnType<typeof analyzeProfit>;
