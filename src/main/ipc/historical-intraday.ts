import { chinaClock, normalizeSymbol, type IntradaySeries } from '@/shared/domain';
import type { CandleBar } from '@/shared/kline';
import { demoDaily, demoMinutes } from '@/shared/demo-kline';
import { classifyRequestError } from '@/main/providers/futu/detail';
import type { KlineService } from '@/main/providers/futu/kline';
import type { MarketState } from '@/main/state/market';
import { requireStock } from './watchlist';

const DEMO_DAYS = 300;
const DEFAULT_DEMO_PRICE = 20;

export function intradayFromMinutes(date: string, bars: CandleBar[]): IntradaySeries {
  let shares = 0;
  let turnover = 0;
  let complete = true;
  const points = bars.map(bar => {
    if (bar.volume == null || (bar.volume > 0 && bar.turnover == null)) complete = false;
    shares += bar.volume ?? 0;
    turnover += bar.turnover ?? 0;
    return {
      t: bar.time,
      high: bar.high,
      low: bar.low,
      p: bar.close,
      volume: bar.volume ?? undefined,
      average: complete && shares > 0 && turnover > 0 ? turnover / shares : undefined,
    };
  });
  return { date, prevClose: bars[0]?.prevClose ?? null, points };
}

export async function queryHistoricalIntraday(
  input: { symbol: string; date: string; matchMode?: MarketState['mode'] },
  state: MarketState,
  klines: KlineService,
) {
  const symbol = normalizeSymbol(input.symbol);
  // 新建持仓和已清仓的股票不一定还在自选中，匹配只查询规范化代码的单日行情。
  if (input.matchMode === undefined) requireStock(state.saved, symbol);
  else if (input.matchMode !== state.mode) throw new Error('行情模式已切换，请重新匹配。');
  const today = chinaClock(Date.now()).date;
  const date = input.date;
  const time = Date.parse(date + 'T00:00:00+08:00');
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(time) ||
    chinaClock(time).date !== date ||
    date > today
  )
    throw new Error('请选择有效的交易日期。');
  if (state.mode === 'demo') {
    const close = state.quotes[symbol]?.prevClose ?? DEFAULT_DEMO_PRICE;
    const daily = demoDaily(symbol, today, close, DEMO_DAYS).filter(bar => bar.tradingDate === date);
    const minutes = daily.length ? demoMinutes(symbol, date, 1, daily) : [];
    return { intraday: intradayFromMinutes(date, minutes) };
  }
  try {
    const minutes = await klines.historicalMinutes(symbol, date);
    return { intraday: intradayFromMinutes(date, minutes) };
  } catch (error) {
    throw classifyRequestError(error);
  }
}
