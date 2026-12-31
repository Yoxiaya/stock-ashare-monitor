import { chinaClock } from '../market';
import type { PositionBook } from './types';
import type { PositionValue } from './valuation';
import { money, rate } from './money';
import type { AssetMark, FundsAccount, FundsSummary, Movement } from './funds';

const dayMs = 86400000;
function marketAt(mark: AssetMark, books: PositionBook[]) {
  let market = 0;
  for (const book of books) {
    const held = book.trades.reduce(
      (sum, trade) =>
        trade.day > mark.day ? sum : sum + (trade.kind === 'sell' ? -trade.quantity : trade.quantity),
      0,
    );
    if (!held) continue;
    const price = mark.prices[book.symbol];
    if (!price) return null;
    market += money(price * held);
  }
  return money(market);
}
export interface AssetPoint {
  day: string;
  at: number;
  total: number;
  net: number;
  profit: number;
  change: number;
  returnPct: number | null;
  dailyPct: number | null;
}
function weightedCapital(flows: Movement[], start: number, end: number) {
  const duration = Math.max(1, end - start);
  return flows.reduce((sum, item) => sum + (item.capital * (end - item.at)) / duration, 0);
}

// 用昨收和昨晚的现金重建总资产，避免把上次打开应用时的盘中快照当作昨收。
export function dailyAccountRate(
  account: FundsAccount,
  summary: FundsSummary,
  rows: (PositionValue & { book: PositionBook })[],
  day: string,
  daily: number | null,
) {
  const start = Date.parse(day + 'T00:00:00+08:00');
  if (account.initializedAt > start || daily === null) return null;
  const cash = summary.ledger.findLast(entry => entry.day < day)?.balance ?? account.initialCash;
  let market = 0;
  for (const row of rows) {
    // 今天补录的已有持仓作为转入资金加权，不能再计入昨日市值。
    const transferred = row.book.trades.reduce(
      (sum, trade) => (trade.day === day && trade.kind === 'opening' ? sum + trade.quantity : sum),
      0,
    );
    const held = row.opening - transferred;
    if (!held) continue;
    if (!row.previous || row.previous <= 0) return null;
    market += money(held * row.previous);
  }
  const flows = summary.ledger.filter(entry => entry.day === day);
  return rate(daily, money(cash + market) + weightedCapital(flows, start, start + dayMs));
}

export function appendAsset(previous: AssetPoint, day: string, total: number, flows: Movement[]): AssetPoint {
  const end = Date.parse(day + 'T00:00:00+08:00') + dayMs;
  const external = flows.reduce((sum, item) => sum + item.capital, 0);
  const weighted = weightedCapital(flows, previous.at, end);
  const net = money(previous.net + external);
  const change = money(total - previous.total - external);
  const dailyPct = change === 0 ? 0 : rate(change, previous.total + weighted);
  const returnPct =
    previous.returnPct === null || dailyPct === null
      ? null
      : ((1 + previous.returnPct / 100) * (1 + dailyPct / 100) - 1) * 100;
  return { day, at: end, total, net, profit: money(total - net), change, returnPct, dailyPct };
}
export function assetHistory(
  account: FundsAccount,
  books: PositionBook[],
  summary: FundsSummary,
  now: number,
) {
  const { initial, ledger, total } = summary;
  const start = account.initializedAt;
  const net = account.priorNet ?? initial;
  const initialPoint: AssetPoint = {
    day: chinaClock(start).date,
    at: start,
    total: initial,
    net,
    profit: money(initial - net),
    change: 0,
    returnPct: 0,
    dailyPct: 0,
  };
  const today = chinaClock(now).date;
  const marks = account.marks.filter(mark => mark.day < today);
  let index = 0;
  let last = initialPoint;
  const points = marks.flatMap(mark => {
    const market = marketAt(mark, books);
    if (market === null) return [];
    const begin = index;
    while (index < ledger.length && ledger[index].day <= mark.day) index++;
    const cash = ledger[index - 1]?.balance ?? account.initialCash;
    last = appendAsset(last, mark.day, money(market + cash), ledger.slice(begin, index));
    return [last];
  });
  return [
    initialPoint,
    ...points,
    ...(total === null ? [] : [appendAsset(last, today, total, ledger.slice(index))]),
  ];
}
