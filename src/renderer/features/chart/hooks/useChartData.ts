import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ViewState } from '@/shared/domain';
import { displayBars, mergeBars } from '@/shared/kline';
import type { Adjustment, CandleBar, ChartPeriod, ChartQuery, KlinePage } from '@/shared/kline';

import { act, notify } from '@/renderer/store/store';

const PAGE_BAR_COUNT = 250;
const MAX_HISTORY_COUNT = 3000;
interface ChartRequest {
  symbol: string;
  period: ChartPeriod;
  adjustment: Adjustment;
  historyCount: number;
  revision: number;
  tick: ViewState['chartTick'];
  quotePrevClose: number | null;
  formingBar: boolean;
}
function usePageRequest() {
  const requestSequence = useRef(0);
  const loadingOlder = useRef(false);
  const [page, setPage] = useState<KlinePage | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  useEffect(() => {
    return () => {
      // 组件卸载时使所有未完成的请求失效。
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestSequence.current++;
    };
  }, []);
  // ---------- 数据获取：基础页 + 向左翻页，请求代次防乱序 ----------
  const fetchPage = useCallback(async (query: ChartQuery, mode: 'replace' | 'older') => {
    const requestId = ++requestSequence.current;
    setIsLoading(true);
    try {
      const result = await window.desktop.run({ type: 'kline-data', query });
      const next = result.klinePage ?? null;
      if (requestId !== requestSequence.current) return;
      if (!next) {
        notify(result.error || '没有收到图表数据');
        return;
      }
      if (mode === 'older' && next.status === 'error') {
        notify(next.note || '历史数据加载失败');
        return;
      }
      setPage(prev => (mode === 'older' && prev ? { ...next, bars: mergeBars(prev.bars, next.bars) } : next));
    } catch {
      if (requestId === requestSequence.current) notify('图表数据暂不可用，请稍后重试');
    } finally {
      if (requestId === requestSequence.current) setIsLoading(false);
    }
  }, []);

  return { fetchPage, page, setPage, isLoading, loadingOlder };
}
function useFormingBar(
  { tick, formingBar, quotePrevClose, period, adjustment, symbol }: ChartRequest,
  setPage: ReturnType<typeof usePageRequest>['setPage'],
) {
  const tickForming = useMemo(() => {
    if (
      !formingBar ||
      adjustment === 'backward' ||
      !tick?.forming ||
      tick.symbol !== symbol ||
      tick.period !== period ||
      tick.adjustment !== adjustment
    )
      return null;
    return period === '1d' ? { ...tick.forming, prevClose: quotePrevClose } : tick.forming;
  }, [tick, formingBar, quotePrevClose, period, adjustment, symbol]);
  const previous = useRef<CandleBar | null>(null);
  useEffect(() => {
    const bar = previous.current;
    if (bar && tickForming && bar.time < tickForming.time) {
      setPage(old =>
        old && old.bars.length && old.bars.at(-1)!.time < bar.time
          ? { ...old, bars: [...old.bars, { ...bar, completed: true }] }
          : old,
      );
    }
    previous.current = tickForming;
  }, [tickForming, setPage]);

  return tickForming;
}
export function useChartData(request: ChartRequest) {
  const { symbol, period, adjustment, revision } = request;
  const count = Math.min(MAX_HISTORY_COUNT, Math.max(PAGE_BAR_COUNT, request.historyCount));
  const { fetchPage, page, setPage, isLoading, loadingOlder } = usePageRequest();
  const tickForming = useFormingBar(request, setPage);
  useEffect(() => {
    if (period === 'intraday') {
      setPage(null);
      return;
    }
    void fetchPage({ symbol, period, adjustment, count }, 'replace');
  }, [symbol, period, adjustment, setPage, revision, count, fetchPage]);

  const loadOlder = useCallback(async () => {
    if (!page?.hasMore || loadingOlder.current || !page.bars.length || period === 'intraday') return;
    loadingOlder.current = true;
    try {
      await fetchPage(
        { symbol, period, adjustment, count: PAGE_BAR_COUNT, before: page.bars[0].time },
        'older',
      );
    } finally {
      loadingOlder.current = false;
    }
  }, [symbol, period, adjustment, fetchPage, page, loadingOlder]);
  // 手动刷新：分时走详情刷新，其余周期直接重发当前查询（force 绕过缓存新鲜度）。
  const refresh = useCallback(() => {
    if (period === 'intraday') void act({ type: 'detail-refresh' });
    else void fetchPage({ symbol, period, adjustment, count: PAGE_BAR_COUNT, refresh: true }, 'replace');
  }, [fetchPage, period, adjustment, symbol]);
  const bars = useMemo(() => displayBars(page?.bars ?? [], tickForming), [page, tickForming]);

  return { page, bars, isLoading, refresh, loadOlder, tickForming };
}
