import { chinaClock } from '@/shared/domain';
import type { Command, Mode, ViewState } from '@/shared/domain';
import { isAdjustment, isChartPeriod } from '@/shared/kline';
import { demoKlinePage } from '@/shared/demo-kline';
import { KlineService } from '@/main/providers/futu/kline';
import { type Saved } from '@/main/database/profile';

function validateQuery(input: Extract<Command, { type: 'kline-data' }>, saved: Saved) {
  const query = input.query;
  const comparison = input.costComparison === true;
  if (
    !/^(SH|SZ)\.\d{6}$/.test(query.symbol) ||
    !isChartPeriod(query.period) ||
    !isAdjustment(query.adjustment) ||
    !Number.isFinite(query.count) ||
    query.count < 20 ||
    query.count > 3000 ||
    (query.before !== undefined && (!Number.isFinite(query.before) || query.before <= 0))
  )
    throw new Error('无法识别图表查询。');
  if (query.period === 'intraday') throw new Error('分时数据使用分时接口。');
  // 清仓后可能已经移出自选，对照仅允许查询有流水的股票和不复权日线。
  if (comparison) {
    if (
      query.period !== '1d' ||
      query.adjustment !== 'none' ||
      saved.hidePositions ||
      !saved.positions.some(book => book.symbol === query.symbol && book.trades.length)
    )
      throw new Error('无法读取该持仓的历史行情。');
  } else if (!saved.stocks.some(stock => stock.symbol === query.symbol))
    throw new Error('请先添加股票到自选。');
  return query;
}

export async function queryKline(
  input: Extract<Command, { type: 'kline-data' }>,
  saved: Saved,
  mode: Mode,
  quotes: ViewState['quotes'],
  klines: KlineService,
  session: () => { active: boolean },
) {
  const query = validateQuery(input, saved);
  if (input.costComparison !== true && query.before === undefined) klines.setViewing(query);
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
    return {
      klinePage: {
        query,
        bars: page.bars,
        hasMore: page.hasMore,
        asOf: Date.now(),
        note: label + ' · 模拟行情',
        status: 'ready' as const,
      },
    };
  }
  return { klinePage: await klines.page(query, session().active) };
}
