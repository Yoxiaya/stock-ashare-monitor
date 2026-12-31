import { layout } from '@/main/window/layout';
import { isChartPeriod } from '@/shared/kline';
import { normalizeSymbol } from '@/shared/domain';
import type { Command } from '@/shared/domain';
import { requireStock } from '@/main/ipc/watchlist';
import { queryHistoricalIntraday } from './historical-intraday';
import { queryKline } from '@/main/ipc/chart';
import type { MarketState } from '@/main/state/market';
import type { ChartSession } from '@/main/services/chart-session';

export function handleDetails(
  input: Extract<
    Command,
    {
      type:
        | 'group-series'
        | 'detail-target'
        | 'detail-refresh'
        | 'detail-chart'
        | 'kline-data'
        | 'chart-period'
        | 'chart-prefs';
    }
  >,
  state: MarketState,
  charts: ChartSession,
  visible: () => boolean,
  publish: () => void,
) {
  const { detailService, klines } = charts;
  const { saved, mode, quotes } = state;
  switch (input.type) {
    case 'group-series': {
      const { symbol, kind } = input;
      if (
        input.mode !== mode ||
        typeof symbol !== 'string' ||
        normalizeSymbol(symbol) !== symbol ||
        !saved.groups.some(group => group.symbols.includes(symbol)) ||
        (kind !== 'intraday' && kind !== 'daily')
      )
        throw new Error('分组成员或行情模式已变化，请重新打开走势。');
      return charts.groupHistory.query(symbol, kind, input.refresh === true);
    }
    case 'detail-target': {
      if (input.tab !== 'overview' && input.tab !== 'technical') throw new Error('无法识别详情子页。');
      if (input.symbol === null) {
        detailService.setTarget(null, input.tab);
        // 离开图表后停止当前 K 线轮询与校准。
        charts.stopViewing();
        publish();
        return;
      }
      const symbol = normalizeSymbol(input.symbol);
      requireStock(saved, symbol);
      if (klines.viewingQuery && klines.viewingQuery.symbol !== symbol) {
        charts.stopViewing();
      }
      detailService.setTarget(symbol, input.tab);
      // 实盘模式立即按当前可见性补一次调度，避免等待下个周期；模拟模式绝不请求富途。
      if (mode === 'live') {
        detailService.tick({
          visible: visible(),
          trading: state.session().active,
        });
      }
      publish();
      return;
    }
    case 'detail-refresh': {
      if (mode === 'demo') return;
      const message = detailService.refresh();
      if (message) throw new Error(message);
      publish();
      return;
    }
    case 'detail-chart': {
      if (input.resource === 'historical-intraday') return queryHistoricalIntraday(input, state, klines);
      if (input.resource !== 'intraday' && input.resource !== 'kline') throw new Error('无法识别图表数据。');
      if (mode === 'demo') return input.resource === 'intraday' ? { intraday: null } : { kline: null };
      return input.resource === 'intraday'
        ? { intraday: detailService.payload('intraday') }
        : { kline: detailService.payload('kline') };
    }
    case 'kline-data':
      return queryKline(input, saved, mode, quotes, klines, () => state.session());

    case 'chart-period': {
      const symbol = normalizeSymbol(input.symbol);
      requireStock(saved, symbol);
      if (input.mode !== mode || !isChartPeriod(input.period))
        throw new Error('行情模式或周期已变化，请重新选择。');
      charts.setSymbolPeriod(symbol, input.period);
      publish();
      return;
    }
    case 'chart-prefs':
      charts.setPreferences(input.patch, layout === 'compact');
      publish();
      return;
  }
}
