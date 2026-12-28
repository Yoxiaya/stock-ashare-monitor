import { chinaClock } from '../market';
import { changeBooks } from './trade';
import { roundTrips } from './round-trip';
import type { PositionBook, TradeInput } from './types';
import { positionValue } from './valuation';

function appendPreview(book: PositionBook, trade: TradeInput, at: number) {
  const [next] = changeBooks(
    [book],
    { type: 'position', mode: 'demo', action: 'record', symbol: book.symbol, name: book.name, trade },
    at,
    'preview-' + trade.kind,
  );
  return next;
}

export function previewTrade(book: PositionBook, trade: TradeInput, at: number) {
  if (trade.kind === 'opening') throw new Error('请选择加仓或减仓。');
  const next = appendPreview(book, trade, at);
  const day = chinaClock(at).date;
  const before = positionValue(book, undefined, day);
  const after = positionValue(next, undefined, day);
  const gross = trade.price * trade.quantity;
  const cash = trade.kind === 'buy' ? gross + trade.fee : gross - trade.fee;
  return { before, after, cash };
}

interface RoundTripPlan {
  first: 'buy' | 'sell';
  quantity: number;
  buyPrice: number;
  sellPrice: number;
  buyFee: number;
  sellFee: number;
}

export function previewRoundTrip(book: PositionBook, plan: RoundTripPlan, at: number) {
  const day = chinaClock(at).date;
  const before = positionValue(book, undefined, day);
  const { first, quantity, buyPrice, sellPrice, buyFee, sellFee } = plan;
  if (quantity > before.quantity) throw new Error('做 T 数量不能超过当前持仓。');
  const buy: TradeInput = { kind: 'buy', quantity, price: buyPrice, fee: buyFee, feePending: false };
  const sell: TradeInput = { kind: 'sell', quantity, price: sellPrice, fee: sellFee, feePending: false };
  const interim = appendPreview(book, first === 'buy' ? buy : sell, at);
  const next = appendPreview(interim, first === 'buy' ? sell : buy, at);
  // 本轮收益只配对计划中的两笔，成本则沿用完整持仓历史（含清仓重置）。
  const pair = { ...next, trades: next.trades.slice(book.trades.length) };
  const result = roundTrips(pair).get(day);
  if (!result) throw new Error('无法配对，请检查买卖数量和价格。');
  const after = positionValue(next, undefined, day);
  return { ...result, before, after, isReopened: first === 'sell' && quantity === before.quantity };
}
