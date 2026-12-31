import { applyTiming, locateTrade } from './trade-time';
import { calculateTradeFees } from './fees';
import { isExchangeFund, chinaClock, normalizeSymbol, type Quote } from '@/shared/domain';
import type { TradeInput, Trade, PositionBook, PositionCommand } from './types';

export function quantityOf(book: PositionBook) {
  return book.trades.reduce((sum, t) => sum + (t.kind === 'sell' ? -t.quantity : t.quantity), 0);
}

export function canChangeEntry(book: PositionBook, id: string) {
  const index = book.trades.findIndex(t => t.id === id);
  return (
    index >= 0 &&
    book.trades[index].kind !== 'sell' &&
    quantityOf({ ...book, trades: book.trades.slice(0, index) }) === 0
  );
}

export function validateTrades(trades: Trade[]) {
  let quantity = 0;
  for (const trade of trades) {
    if (!['opening', 'buy', 'sell'].includes(trade.kind)) throw new Error('交易类型无效。');
    if (!Number.isSafeInteger(trade.quantity) || trade.quantity <= 0) throw new Error('数量请填写正整数。');
    if (!Number.isFinite(trade.price) || trade.price <= 0 || trade.price > 1_000_000)
      throw new Error('价格无效。');
    if (!Number.isFinite(trade.fee) || trade.fee < 0 || trade.fee > 100_000_000)
      throw new Error('费用无效。');
    if (trade.kind === 'opening' && quantity) throw new Error('已有持仓，请使用加仓或编辑原记录。');
    quantity += trade.kind === 'sell' ? -trade.quantity : trade.quantity;
    if (quantity < 0) throw new Error('减仓数量超过当时持仓，请核对流水。');
    if (quantity > 1_000_000_000) throw new Error('持仓数量过大。');
  }
}

function tradeFields(symbol: string, input: TradeInput) {
  const { kind, price, quantity, fee } = input;
  const feePending = kind !== 'opening' && input.feePending === true;
  if (feePending && fee !== 0) throw new Error('待补费用请留空。');
  const feeSource = feePending || kind === 'opening' ? undefined : input.feeSource;
  if (feeSource !== undefined && feeSource !== 'confirmed' && feeSource !== 'estimated')
    throw new Error('无法识别交易费用来源。');
  // 以保存时的费率留存明细，今后费率变动不重算历史费用。
  const estimate =
    feeSource === 'estimated'
      ? calculateTradeFees({ kind, price, quantity, isFund: isExchangeFund(symbol) })
      : null;
  if (feeSource === 'estimated' && estimate?.total !== fee)
    throw new Error('预估费用与成交信息不符，请重新计算。');
  return { kind, price, quantity, fee, feePending, feeSource, feeBreakdown: estimate?.breakdown };
}

function orderDay(trades: Trade[], id: string) {
  const index = trades.findIndex(t => t.id === id);
  const day = trades[index].day;
  let start = index,
    end = index + 1;
  while (start && trades[start - 1].day === day && trades[start - 1].kind !== 'opening') start--;
  while (end < trades.length && trades[end].day === day && trades[end].kind !== 'opening') end++;
  return [
    ...trades.slice(0, start),
    ...trades.slice(start, end).toSorted((a, b) => a.at - b.at),
    ...trades.slice(end),
  ];
}

function resolveExecutionTime(time: string | undefined, kind: Trade['kind'], at: number) {
  if (time != null && (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new Error('成交时间请填写时和分。');
  }
  return function executionAt(original: number, day: string) {
    if (!time || kind === 'opening') return original;
    const value = Date.parse(day + 'T' + time + ':00+08:00');
    if (!Number.isFinite(value) || value > at) throw new Error('成交时间不能晚于现在。');
    return Math.floor(original / 60000) === value / 60000 ? original : value;
  };
}
function removeTrade(books: PositionBook[], book: PositionBook | undefined, tradeId: string) {
  if (!book || !tradeId || typeof tradeId !== 'string') throw new Error('流水已不存在，请重新打开。');
  const trades = book.trades.filter(trade => trade.id !== tradeId);
  if (trades.length !== book.trades.length - 1) throw new Error('流水已变化，请重新打开。');
  if (!trades.length) return books.filter(item => item !== book);
  // 删除买入或清仓记录可能使后续卖出超量，或使下一轮期初持仓失效。
  validateTrades(trades);
  return books.map(item => (item === book ? { ...book, trades } : item));
}

// 编辑原流水后重新校验全部交易，避免改动早期数量造成后续负持仓。
export function changeBooks(
  books: PositionBook[],
  cmd: PositionCommand,
  at: number,
  id: string,
  quote?: Quote,
) {
  const symbol = normalizeSymbol(cmd.symbol);
  const book = books.find(b => b.symbol === symbol);
  if (cmd.action === 'locate') return locateTrade(books, book, cmd.tradeId, cmd.markerAt, at);
  if (cmd.action === 'delete-trade') return removeTrade(books, book, cmd.tradeId);
  if (cmd.action === 'delete') {
    if (!book) throw new Error('持仓记录已不存在。');
    return books.filter(b => b !== book);
  }
  if (cmd.action !== 'record' || !cmd.trade || typeof cmd.name !== 'string')
    throw new Error('持仓参数无效。');
  let trades = book?.trades ?? [];
  const fields = tradeFields(symbol, cmd.trade);
  const { kind } = fields;
  const executionAt = resolveExecutionTime(cmd.executionTime, kind, at);
  if (cmd.editId != null) {
    const index = trades.findIndex(t => t.id === cmd.editId);
    if (
      !book ||
      index < 0 ||
      (trades[index].kind !== kind && (kind === 'sell' || !canChangeEntry(book, cmd.editId)))
    )
      throw new Error('流水已变化，请重新打开。');
    const original = trades[index];
    trades = trades.with(
      index,
      applyTiming({ ...original, ...fields, at: executionAt(original.at, original.day) }, cmd, original),
    );
  } else {
    const day = chinaClock(at).date;
    const previousClose = resolvePreviousClose(quote, symbol, day);
    trades = [
      ...trades,
      applyTiming({ ...fields, id, at: executionAt(at, day), day, previousClose, recordedAt: at }, cmd),
    ];
  }
  // 只在当前持仓周期内重排，补费不能跨过清仓后的期初记录。
  if (cmd.executionTime && kind !== 'opening') trades = orderDay(trades, cmd.editId ?? id);
  validateTrades(trades);
  const next = { symbol, name: cmd.name.trim().slice(0, 40) || book?.name || '', trades };
  return book ? books.map(b => (b === book ? next : b)) : [...books, next];
}

function resolvePreviousClose(quote: Quote | undefined, symbol: string, day: string) {
  return quote?.symbol === symbol &&
    chinaClock(quote.at).date === day &&
    quote.prevClose &&
    quote.prevClose > 0
    ? quote.prevClose
    : null;
}
