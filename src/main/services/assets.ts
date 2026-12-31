import { chinaClock, staleAfter } from '@/shared/domain/market';
import { quantityOf } from '@/shared/domain/portfolio/trade';
import type { MarketState } from '../state/market';
import { writeSetting } from '../database/settings';

const intervalMs = 60000;
const closingMinute = 900;
export function archiveAssets(state: MarketState, force: boolean) {
  const funds = state.saved.funds;
  if (!funds) return;
  const now = Date.now();
  const { date: day, minute } = chinaClock(now);
  const last = funds.marks.at(-1);
  if (now < funds.initializedAt || (last && now < last.at)) return;
  const closing = last && minute >= closingMinute && chinaClock(last.at).minute < closingMinute;
  if (!force && last?.day === day && !closing && now - last.at < intervalMs) return;
  const held = state.saved.positions.filter(book => quantityOf(book) > 0);
  const quotes = held.map(book => state.quotes[book.symbol]);
  if (quotes.some(quote => !quote || !(quote.price > 0) || !Number.isFinite(quote.price))) return;
  if (
    state.mode === 'live' &&
    quotes.some(quote => {
      const time = chinaClock(quote.at);
      return (
        time.date !== day ||
        (state.session().active && now - quote.at > staleAfter) ||
        (minute >= closingMinute && time.minute < closingMinute)
      );
    })
  )
    return;
  const prices = Object.fromEntries(quotes.map(quote => [quote.symbol, quote.price]));
  const mark = { day, at: now, prices };
  if (last?.day === day && JSON.stringify(prices) === JSON.stringify(last.prices) && !closing) return;
  const marks = last?.day === day ? funds.marks.with(-1, mark) : [...funds.marks, mark];
  const profile = { ...state.saved, funds: { ...funds, marks } };
  writeSetting(state.mode, profile);
  state.saved = profile;
}
