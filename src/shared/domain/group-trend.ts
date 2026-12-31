import type { GroupSeries } from '../contracts/desktop';
import { chinaClock, quoteValue, type Quote } from './market';

export const trendPeriods = ['分时', '5日', '1月', '3月', '1年'] as const;
export type TrendPeriod = (typeof trendPeriods)[number];
export interface TrendTarget {
  id: string;
  name: string;
  symbols: string[];
}
export interface TrendInput {
  period: TrendPeriod;
  targets: TrendTarget[];
  quotes: Record<string, Quote>;
  series: Record<string, GroupSeries>;
}
type Changes = Map<string, number>;
type Member = { symbol: string; changes: Changes };
const MINUTE_MS = 60_000;
const OPEN = 570,
  BREAK = 690,
  RESUME = 780,
  CLOSE = 900;
const MINUTES_PER_HOUR = 60;
const PERCENT_PRECISION = 1_000_000;
function priceChange(price: number, base: number) {
  return Math.round((price / base - 1) * 100 * PERCENT_PRECISION) / PERCENT_PRECISION;
}
const FIVE_SESSIONS = 5;
const months = { '1月': 1, '3月': 3, '1年': 12 };

function minuteLabel(minute: number) {
  return (
    String(Math.floor(minute / MINUTES_PER_HOUR)).padStart(2, '0') +
    ':' +
    String(minute % MINUTES_PER_HOUR).padStart(2, '0')
  );
}
export const sessionLabels = Array.from({ length: CLOSE - OPEN + 1 }, (_, index) => OPEN + index)
  .filter(minute => minute <= BREAK || minute >= RESUME)
  .map(minuteLabel);

function latestSession(symbols: string[], { quotes, series }: TrendInput) {
  return symbols.reduce((latest, symbol) => {
    const source = series[symbol];
    const day = source?.kind === 'intraday' ? source.series.date : '';
    const quote = quotes[symbol];
    const date = quote && quoteValue(quote, 'change') != null ? chinaClock(quote.at).date : '';
    return [latest, day, date].toSorted().at(-1)!;
  }, '');
}

function minuteChanges(symbol: string, date: string, { series, quotes }: TrendInput) {
  const data = series[symbol];
  const live = quotes[symbol];
  const quote = live && chinaClock(live.at).date === date ? live : undefined;
  const source = data?.kind === 'intraday' && data.series.date === date ? data.series : null;
  const base = source?.prevClose ?? quote?.prevClose;
  const start = Date.parse(date + 'T00:00:00+08:00');
  const changes: Changes = new Map();
  if (base && base > 0) {
    for (const { t, p } of source?.points ?? []) {
      const minute = Math.floor((t - start) / MINUTE_MS);
      if (minute < OPEN || minute > CLOSE || (minute > BREAK && minute < RESUME) || !(p > 0)) continue;
      changes.set(minuteLabel(minute), priceChange(p, base));
    }
  }
  const change = quote ? quoteValue(quote, 'change') : null;
  if (quote && change != null && quote.at >= (source?.points.at(-1)?.t ?? 0)) {
    const minute = Math.min(CLOSE, Math.max(OPEN, chinaClock(quote.at).minute));
    changes.set(minuteLabel(minute > BREAK && minute < RESUME ? BREAK : minute), change);
  }
  return { symbol, changes };
}

function dailyRange(dates: string[], period: Exclude<TrendPeriod, '分时'>) {
  if (period === '5日')
    return { labels: dates.slice(-(FIVE_SESSIONS + 1)), partial: dates.length <= FIVE_SESSIONS };
  const end = dates.at(-1);
  if (!end) return { labels: [], partial: false };
  const boundary = new Date(end);
  const day = boundary.getUTCDate();
  boundary.setUTCMonth(boundary.getUTCMonth() - months[period], 1);
  const lastDay = new Date(Date.UTC(boundary.getUTCFullYear(), boundary.getUTCMonth() + 1, 0)).getUTCDate();
  boundary.setUTCDate(Math.min(day, lastDay));
  const start = boundary.toISOString().slice(0, 10);
  const baseIndex = dates.findLastIndex(date => date <= start);
  return { labels: dates.slice(Math.max(0, baseIndex)), partial: baseIndex < 0 };
}

function history(symbols: string[], input: TrendInput, period: Exclude<TrendPeriod, '分时'>) {
  const { series, targets } = input;
  const primary = new Set(targets[0]?.symbols);
  const prices = symbols.map(symbol => {
    const source = series[symbol];
    return { symbol, values: source?.kind === 'daily' ? source.prices : [] };
  });
  const dates = new Set(
    prices.filter(item => primary.has(item.symbol)).flatMap(item => item.values.map(point => point.date)),
  );
  const { labels, partial } = dailyRange([...dates].toSorted(), period);
  const members = prices.map(({ symbol, values }) => {
    const base = values.find(point => point.date === labels[0])?.price;
    const changes: Changes = new Map();
    if (base && base > 0) {
      for (const { date, price } of values)
        if (date >= labels[0] && price > 0) changes.set(date, priceChange(price, base));
    }
    return { symbol, changes };
  });
  return { labels, members, date: '', partial };
}

function timeline(input: TrendInput) {
  const symbols = [...new Set(input.targets.flatMap(target => target.symbols))];
  if (input.period !== '分时') return history(symbols, input, input.period);
  const date = latestSession(input.targets[0]?.symbols ?? [], input);
  const members = symbols.map(symbol => minuteChanges(symbol, date, input));
  const last = sessionLabels.findLastIndex(label =>
    members.slice(0, input.targets[0]?.symbols.length ?? 0).some(item => item.changes.has(label)),
  );
  return { labels: sessionLabels.slice(0, last + 1), members, date, partial: false };
}

// 只从首条有效观测开始向后使用最近价，不用未来的成交补齐早盘。
function align(member: Member, labels: string[]) {
  let value: number | null = null;
  return labels.map(label => {
    value = member.changes.get(label) ?? value;
    return value;
  });
}

export function groupTrend(input: TrendInput) {
  const { labels, members, date, partial } = timeline(input);
  const aligned = new Map(members.map(member => [member.symbol, align(member, labels)]));
  const lines = input.targets.map(target => {
    const rows = target.symbols.map(symbol => aligned.get(symbol)!);
    const samples = labels.map((_, index) => {
      const values = rows.map(row => row[index]).filter(value => value != null);
      const value = values.length ? values.reduce((sum, item) => sum + item, 0) / values.length : null;
      return { value, count: values.length };
    });
    return { ...target, samples };
  });
  const rows = (input.targets[0]?.symbols ?? []).map(symbol => ({
    symbol,
    change: aligned.get(symbol)?.at(-1) ?? null,
  }));
  const values = (lines[0]?.samples ?? []).map(sample => sample.value).filter(value => value != null);
  return {
    labels,
    partial,
    date,
    lines,
    rows,
    high: values.length ? Math.max(...values) : null,
    low: values.length ? Math.min(...values) : null,
    up: rows.filter(row => row.change != null && row.change > 0).length,
    down: rows.filter(row => row.change != null && row.change < 0).length,
    flat: rows.filter(row => row.change === 0).length,
  };
}
export type TrendResult = ReturnType<typeof groupTrend>;
