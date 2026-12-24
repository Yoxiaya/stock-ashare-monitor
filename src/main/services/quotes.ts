import { chinaClock, quotePermissionDenied } from '@/shared/domain';
import type { Quote } from '@/shared/domain';
import type { MarketState } from '@/main/state/market';

// 只更新已跟踪股票，拒绝旧报价和不应覆盖同时间推送的快照。
export function applyQuote(
  state: Pick<MarketState, 'saved' | 'quotes' | 'subscriptions' | 'series'>,
  quote: Quote,
  push: boolean,
) {
  const { saved, quotes, subscriptions, series } = state;
  const stock = saved.stocks.find(({ symbol }) => symbol === quote.symbol);
  if (!stock) return false;
  const existing = quotes[quote.symbol];
  if (existing && quote.at < existing.at) return false;
  if (
    existing &&
    !push &&
    quote.at === existing.at &&
    (existing.snapshot || subscriptions[quote.symbol] !== quotePermissionDenied)
  )
    return false;
  quotes[quote.symbol] = quote;
  let points = series[quote.symbol] ?? [];
  if (existing && chinaClock(quote.at).date !== chinaClock(existing.at).date) points = [];
  const point = { t: quote.at, p: quote.price };
  if (points.at(-1)?.t === quote.at) series[quote.symbol] = [...points.slice(0, -1), point];
  else if (points.at(-1)?.p !== quote.price) series[quote.symbol] = [...points.slice(-119), point];
  return true;
}
