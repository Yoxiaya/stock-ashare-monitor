import type { DetailTab, DetailView, Quote } from '../../../shared/domain';
// 模拟模式不请求富途：详情数据只用本地报价推导，缺失的指标显示「—」。
export function demoDetailView(symbol: string, tab: DetailTab, quote: Quote | undefined): DetailView | null {
  if (!symbol) return null;
  if (!quote) {
    return {
      symbol,
      tab,
      snapshot: { status: 'empty', at: 0, fetchedAt: 0, note: '等待模拟报价' },
      intraday: { status: 'empty', at: 0, fetchedAt: 0, note: '等待模拟报价' },
      kline: { status: 'empty', at: 0, fetchedAt: 0, note: '模拟模式暂无日线数据', asOf: '', bars: 0 },
      data: null,
    };
  }
  return {
    symbol,
    tab,
    snapshot: {
      status: 'ready',
      at: quote.at,
      fetchedAt: quote.receivedAt,
      note: '模拟行情，仅本地报价字段',
    },
    intraday: { status: 'empty', at: 0, fetchedAt: 0, note: '模拟模式使用最近报价走势' },
    kline: { status: 'empty', at: 0, fetchedAt: 0, note: '模拟模式暂无日线数据', asOf: '', bars: 0 },
    data: {
      symbol,
      updateTime: quote.at,
      last: quote.price,
      open: quote.open,
      high: quote.high,
      low: quote.low,
      prevClose: quote.prevClose,
      volume: quote.volume,
      turnover: null,
      avgPrice: null,
      turnoverRate: null,
      amplitude: null,
      volumeRatio: null,
      bidPrice: null,
      askPrice: null,
      bidAskRatio: null,
      pe: null,
      peTtm: null,
      pb: null,
      dividendTtm: null,
      totalMarketVal: null,
      circularMarketVal: null,
      issuedShares: null,
      outstandingShares: null,
      change5: null,
      change20: null,
      change60: null,
    },
  };
}
