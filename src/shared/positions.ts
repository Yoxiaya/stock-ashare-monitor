import { periodStart, type ChartPeriod } from './kline';
import { chinaClock, normalizeSymbol, type Mode, type Quote } from './domain';

export const positionFields = ['name', 'quantity', 'average', 'price', 'value', 'daily', 'floating', 'returnPct'] as const;
export interface PositionPrefs {
  daily: boolean;
  sort: { key: typeof positionFields[number]; desc: boolean } | null;
}
export type TradeKind = 'opening' | 'buy' | 'sell';
export interface TradeInput {
  kind: TradeKind;
  quantity: number;
  price: number;
  fee: number;
  feePending?: boolean;
}
export interface Trade extends TradeInput {
  id: string;
  at: number;
  day: string;
  previousClose: number | null;
}
export interface PositionBook {
  symbol: string;
  name: string;
  trades: Trade[];
}
export type PositionCommand = { type: 'position'; mode: Mode; symbol: string } & (
  | { action: 'record'; name: string; trade: TradeInput; editId?: string; executionTime?: string }
  | { action: 'delete' }
);

export function quantityOf(book: PositionBook) {
  return book.trades.reduce((sum, t) => sum + (t.kind === 'sell' ? -t.quantity : t.quantity), 0);
}

export function canChangeEntry(book: PositionBook, id: string) {
  const index = book.trades.findIndex(t => t.id === id);
  return index >= 0 && book.trades[index].kind !== 'sell' &&
    quantityOf({ ...book, trades: book.trades.slice(0, index) }) === 0;
}

function validate(trades: Trade[]) {
  let quantity = 0;
  for (const trade of trades) {
    if (!['opening', 'buy', 'sell'].includes(trade.kind)) throw new Error('交易类型无效。');
    if (!Number.isSafeInteger(trade.quantity) || trade.quantity <= 0) throw new Error('数量请填写正整数。');
    if (!Number.isFinite(trade.price) || trade.price <= 0 || trade.price > 1_000_000) throw new Error('价格无效。');
    if (!Number.isFinite(trade.fee) || trade.fee < 0 || trade.fee > 100_000_000) throw new Error('费用无效。');
    if (trade.kind === 'opening' && quantity) throw new Error('已有持仓，请使用加仓或编辑原记录。');
    quantity += trade.kind === 'sell' ? -trade.quantity : trade.quantity;
    if (quantity < 0) throw new Error('减仓数量超过当时持仓，请核对流水。');
    if (quantity > 1_000_000_000) throw new Error('持仓数量过大。');
  }
}

// 编辑原流水后重新校验全部交易，避免改动早期数量造成后续负持仓。
export function changeBooks(books: PositionBook[], cmd: PositionCommand, at: number, id: string, quote?: Quote) {
  const symbol = normalizeSymbol(cmd.symbol);
  const book = books.find(b => b.symbol === symbol);
  if (cmd.action === 'delete') {
    if (!book) throw new Error('持仓记录已不存在。');
    return books.filter(b => b !== book);
  }
  if (cmd.action !== 'record' || !cmd.trade || typeof cmd.name !== 'string') throw new Error('持仓参数无效。');
  const trades = book?.trades.slice() ?? [];
  const { kind, price, quantity, fee } = cmd.trade;
  const feePending = kind !== 'opening' && cmd.trade.feePending === true;
  if (feePending && fee !== 0) throw new Error('待补费用请留空。');
  const fields = { kind, price, quantity, fee, feePending };
  const time = cmd.executionTime;
  if (time != null && (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new Error('成交时间请填写时和分。');
  }
  function executionAt(original: number, day: string) {
    if (!time || kind === 'opening') return original;
    const value = Date.parse(day + 'T' + time + ':00+08:00');
    if (!Number.isFinite(value) || value > at) throw new Error('成交时间不能晚于现在。');
    return Math.floor(original / 60000) === value / 60000 ? original : value;
  }
  if (cmd.editId != null) {
    const index = trades.findIndex(t => t.id === cmd.editId);
    if (!book || index < 0 || (trades[index].kind !== kind && (kind === 'sell' || !canChangeEntry(book, cmd.editId)))) throw new Error('流水已变化，请重新打开。');
    const original = trades[index];
    trades[index] = { ...original, ...fields, at: executionAt(original.at, original.day) };
  } else {
    const day = chinaClock(at).date;
    const previousClose = quote?.symbol === symbol && chinaClock(quote.at).date === day && quote.prevClose && quote.prevClose > 0
      ? quote.prevClose : null;
    trades.push({ ...fields, id, at: executionAt(at, day), day, previousClose });
  }
  // 只在当前持仓周期内重排，补费不能跨过清仓后的期初记录。
  if (time && kind !== 'opening') {
    const index = trades.findIndex(t => t.id === (cmd.editId ?? id));
    const day = trades[index].day;
    let start = index, end = index + 1;
    while (start && trades[start - 1].day === day && trades[start - 1].kind !== 'opening') start--;
    while (end < trades.length && trades[end].day === day && trades[end].kind !== 'opening') end++;
    trades.splice(start, end - start, ...trades.slice(start, end).sort((a, b) => a.at - b.at));
  }
  validate(trades);
  const next = { symbol, name: cmd.name.trim().slice(0, 40) || book?.name || '', trades };
  return book ? books.map(b => b === book ? next : b) : [...books, next];
}

const rate = (pnl: number | null, base: number) => pnl == null || base <= 0 ? null : pnl / base * 100;
const money = (value: number) => {
  const units = Math.round(Math.abs(value) * 100 + 1e-8);
  return units === 0 ? 0 : Math.sign(value) * units / 100;
};

export function needsFee(t: Trade) {
  // 旧版本会把空白和显式零都写成 0。
  return t.kind !== 'opening' && (t.feePending ?? (t.fee === 0));
}

export function roundTrips(book: PositionBook) {
  const days = new Map<string, { quantity: number; gross: number; fees: number; pending: boolean; net: number }>();
  const queue: { trade: Trade; remaining: number }[] = [];
  let head = 0;
  for (const trade of book.trades) {
    if (trade.kind === 'opening') continue;
    if (queue[head]?.trade.day !== trade.day) {
      queue.length = 0;
      head = 0;
    }
    let remaining = trade.quantity;
    while (remaining && queue[head] && queue[head].trade.kind !== trade.kind) {
      const lot = queue[head];
      const first = lot.trade;
      const matched = Math.min(lot.remaining, remaining);
      const day = days.get(trade.day) ?? { quantity: 0, gross: 0, fees: 0, pending: false, net: 0 };
      day.quantity += matched;
      day.gross += (trade.price - first.price) * (trade.kind === 'sell' ? 1 : -1) * matched;
      day.fees += matched * (trade.fee / trade.quantity + first.fee / first.quantity);
      day.pending ||= needsFee(first) || needsFee(trade);
      days.set(trade.day, day);
      lot.remaining -= matched;
      remaining -= matched;
      if (!lot.remaining) head++;
    }
    if (remaining) queue.push({ trade, remaining });
  }
  for (const day of days.values()) {
    day.net = money(day.gross - day.fees);
    day.gross = money(day.gross);
    day.fees = money(day.fees);
  }
  return days;
}

export function positionValue(book: PositionBook, quote: Quote | undefined, day: string) {
  let quantity = 0;
  let cost = 0;
  let opening = 0;
  let bought = 0;
  let sold = 0;
  let traded = false;
  const currentQuote = quote && chinaClock(quote.at).date === day;
  let previous = currentQuote ? quote.prevClose : null;
  for (const t of book.trades) {
    const today = t.day === day;
    const cash = t.quantity * t.price;
    if (today && t.previousClose != null && !previous) previous = t.previousClose;
    if (t.kind === 'sell') {
      cost *= (quantity - t.quantity) / quantity;
      quantity -= t.quantity;
      if (today) sold += cash - t.fee;
    } else {
      cost += cash + t.fee;
      quantity += t.quantity;
      if (today && t.kind === 'buy') bought += cash + t.fee;
    }
    if (today && t.kind !== 'opening') traded = true;
    else if (today) opening += t.quantity;
    else opening = quantity;
  }
  const price = quote && quote.price > 0 && Number.isFinite(quote.price) ? quote.price : null;
  const value = !quantity ? 0 : price == null ? null : money(quantity * price);
  const floating = value == null ? null : money(value - cost);
  // 当日损益按持仓市值变化和交易现金流计算，部分卖出和清仓也计入。
  const base = opening && !(previous && previous > 0) ? null : opening * (previous ?? 0) + bought;
  const current = !quantity || currentQuote;
  const daily = base == null || value == null || !current ? null : money(value + sold - base);
  return {
    symbol: book.symbol, quantity, traded, opening, previous, price, cost, average: quantity ? cost / quantity : 0,
    value, floating, returnPct: rate(floating, cost), daily, dailyPct: rate(daily, base ?? 0), base,
  };
}

export type PositionValue = ReturnType<typeof positionValue>;

export function summarizePositions(rows: PositionValue[]) {
  const relevant = rows.filter(row => row.quantity || row.traded);
  const sum = (key: 'value' | 'daily' | 'floating' | 'base') =>
    relevant.some(row => row[key] == null) ? null : money(relevant.reduce((n, row) => n + (row[key] ?? 0), 0));
  const cost = relevant.reduce((n, row) => n + row.cost, 0);
  const floating = sum('floating');
  const daily = sum('daily');
  return { value: sum('value'), floating, returnPct: rate(floating, cost), daily, dailyPct: rate(daily, sum('base') ?? 0) };
}

export interface DailyProfit {
  day: string;
  daily: number;
  pct: number | null;
  base?: number;
  at: number;
  closed: boolean;
  items: { symbol: string; name: string; daily: number }[];
}

// 只归档完整的组合，缺报价时不能把已有部分当成整日盈亏。
export function dailyProfit(books: PositionBook[], quotes: Record<string, Quote>, now: number, live: boolean) {
  const { date: day, weekend, minute } = chinaClock(now);
  if (live && (weekend || minute < 570)) return null;
  const rows = books.map(book => ({ ...positionValue(book, quotes[book.symbol], day), book }))
    .filter(row => row.quantity || row.traded);
  if (!rows.length) return null;
  const { daily, dailyPct } = summarizePositions(rows);
  if (daily == null) return null;
  let closed = live && minute >= 900;
  let at = 0;
  for (const row of rows) {
    if (row.quantity) {
      const quote = quotes[row.symbol];
      const time = chinaClock(quote.at).minute;
      if (live && time < 570) return null;
      if (time < 900) closed = false;
      at = Math.max(at, quote.at);
    }
    at = Math.max(at, row.book.trades.at(-1)!.at);
  }
  const items = rows.map(row => ({ symbol: row.symbol, name: row.book.name, daily: row.daily! }));
  const base = rows.reduce((sum, row) => sum + (row.base ?? 0), 0);
  return { day, daily, pct: dailyPct, base, at, closed, items } satisfies DailyProfit;
}

// 补费用只修正成交日现金流，不用今天的报价重算历史市值。
export function adjustProfitFee(record: DailyProfit, symbol: string, old: Trade, next: Trade) {
  const delta = next.fee - old.fee;
  if (!delta || record.day !== old.day || old.kind !== next.kind || old.kind === 'opening' ||
      !record.items.some(item => item.symbol === symbol)) return record;
  const base = record.base ?? (record.pct ? record.daily * 100 / record.pct : undefined);
  const newBase = base == null ? undefined : base + (old.kind === 'buy' ? delta : 0);
  const daily = money(record.daily - delta);
  const items = record.items.map(item => item.symbol === symbol ? { ...item, daily: money(item.daily - delta) } : item);
  return { ...record, items, daily, base: newBase, pct: rate(daily, newBase ?? 0) };
}

export type TradeBucket = Partial<Record<'buy' | 'sell', { quantity: number; cash: number }>>;

// 使用实际存在的时间点，缺失的 K 线不能把标记吸附到其他交易日。
export function tradeBuckets(trades: Trade[], period: ChartPeriod, times: number[]) {
  const buckets = new Map<number, TradeBucket>();
  if (!trades.length || !times.length) return buckets;
  const available = new Set(times);
  for (const trade of trades) {
    if (trade.kind === 'opening') continue;
    let time = periodStart(period, trade.at);
    if (period === 'intraday') {
      let left = 0, right = times.length;
      while (left < right) {
        const mid = (left + right) >>> 1;
        if (times[mid] < time) left = mid + 1;
        else right = mid;
      }
      const nearest = left === times.length || (left && time - times[left - 1] < times[left] - time)
        ? times[left - 1] : times[left];
      if (Math.abs(nearest - time) > 60000 || chinaClock(nearest).date !== trade.day) continue;
      time = nearest;
    }
    if (!available.has(time)) continue;
    const bucket: TradeBucket = buckets.get(time) ?? {};
    const side = bucket[trade.kind] ?? { quantity: 0, cash: 0 };
    side.quantity += trade.quantity;
    side.cash += trade.price * trade.quantity;
    bucket[trade.kind] = side;
    buckets.set(time, bucket);
  }
  return buckets;
}
