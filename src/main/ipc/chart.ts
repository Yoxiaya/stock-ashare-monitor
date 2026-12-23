import { chinaClock } from '../../shared/domain';
import type { Command, Mode, ViewState } from '../../shared/domain';
import { isAdjustment, isChartPeriod } from '../../shared/kline';

import { demoKlinePage } from '../../shared/demo-kline';

import { KlineService } from '../providers/futu/kline';

import { type Saved } from '../database/profile';

export async function queryKline(
  input: Extract<Command, { type: 'kline-data' }>,
  saved: Saved,
  mode: Mode,
  quotes: ViewState['quotes'],
  klines: KlineService,
  session: () => { active: boolean },
) {
  const query = input.query;
  if (
    !/^(SH|SZ)\.\d{6}$/.test(query.symbol) ||
    !isChartPeriod(query.period) ||
    !isAdjustment(query.adjustment) ||
    !Number.isFinite(query.count) ||
    query.count < 20 ||
    query.count > 3000 ||
    (query.before !== undefined && (!Number.isFinite(query.before) || query.before <= 0))
  ) {
    throw new Error('无法识别图表查询。');
  }
  // 渲染层只允许请求白名单内的股票、周期与复权，禁止携带接口名或任意参数。
  if (!saved.stocks.some(stock => stock.symbol === query.symbol)) throw new Error('请先添加股票到自选。');
  if (query.period === 'intraday') throw new Error('分时数据使用分时接口。');
  if (mode === 'demo') {
    // 模拟模式：固定种子本地生成，绝不请求富途。
    const clock = chinaClock(Date.now());
    const prevClose = quotes[query.symbol]?.prevClose ?? 20;
    const page = demoKlinePage(
      query.symbol,
      query.period,
      query.adjustment,
      clock.date,
      false,
      prevClose,
      query.count,
      query.before,
    );
    const label =
      query.adjustment === 'none' ? '不复权' : query.adjustment === 'forward' ? '前复权' : '后复权';
    if (query.before === undefined) klines.setViewing(query);
    return {
      klinePage: {
        query,
        bars: page.bars,
        hasMore: page.hasMore,
        asOf: Date.now(),
        note: label + ' · 模拟行情',
        status: 'ready',
      },
    };
  }
  if (query.before === undefined) klines.setViewing(query);
  return { klinePage: await klines.page(query, session().active) };
}
