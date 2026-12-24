import type { QuoteProvider } from '@/main/providers/quote-provider';
import { chinaClock } from '@/shared/domain';
import type { MarketState } from '@/main/state/market';

export function createCalendar(
  state: MarketState,
  feed: Pick<QuoteProvider, 'isTradingDay'>,
  publish: () => void,
  now = Date.now,
) {
  let calendarLoadingDate = '';
  let calendarRetryAfter = 0;

  let generation = 0;
  function reset() {
    generation++;
    calendarLoadingDate = '';
    calendarRetryAfter = 0;
    state.sessionDate = '';
    state.tradingDay = null;
  }
  async function loadCalendar() {
    if (state.mode !== 'live' || state.connection.phase !== 'connected') return;
    const today = chinaClock(now());
    if (
      today.weekend ||
      today.date === state.sessionDate ||
      today.date === calendarLoadingDate ||
      now() < calendarRetryAfter
    )
      return;
    calendarLoadingDate = today.date;

    const request = generation;
    try {
      const open = await feed.isTradingDay(today.date);
      if (request !== generation || state.mode !== 'live') return;
      state.tradingDay = open;
      state.sessionDate = today.date;
      publish();
    } catch {
      if (request === generation) calendarRetryAfter = now() + 60_000;
    } finally {
      if (request === generation) calendarLoadingDate = '';
    }
  }
  return { reset, loadCalendar };
}
