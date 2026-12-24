import { useState, useLayoutEffect, useRef } from 'react';
import type { IntradaySeries, ViewState } from '@/shared/domain';

// 分时数据按需经 run 取回（批量数据不进 ViewState）；无分时时回退「最近报价」并标注原因。
export function useIntraday(
  state: ViewState,
  symbol: string,
): { points: IntradaySeries['points']; reason: string; prevClose?: number | null } {
  const detail = state.detail && state.detail.symbol === symbol ? state.detail : null;
  const cache = useRef<{ key: string; series: IntradaySeries | null; error?: string }>({
    key: '',
    series: null,
  });
  const [, bump] = useState(0);
  const intradayKey = detail
    ? detail.symbol +
      '|' +
      detail.intraday.status +
      '|' +
      detail.intraday.at +
      '|' +
      detail.intraday.fetchedAt
    : 'none';
  const ready = detail?.intraday.status === 'ready';
  useLayoutEffect(() => {
    if (!ready || cache.current.key === intradayKey) return;
    const wanted = intradayKey;
    let active = true;
    async function fetchIntraday() {
      try {
        const result = await window.desktop.run({ type: 'detail-chart', resource: 'intraday' });
        if (!active) return;
        if (result.error) throw new Error(result.error);
        cache.current = { key: wanted, series: result.intraday ?? null };
      } catch {
        if (!active) return;
        cache.current = { key: wanted, series: null, error: '分时数据获取失败，请刷新重试' };
      }
      bump(value => value + 1);
    }
    void fetchIntraday();
    return () => {
      active = false;
    };
  }, [intradayKey, ready]);
  if (cache.current.key === intradayKey && cache.current.series?.points.length) {
    return { points: cache.current.series.points, prevClose: cache.current.series.prevClose, reason: '' };
  }
  const error = cache.current.key === intradayKey ? cache.current.error : undefined;
  const fallback = state.series[symbol] ?? [];
  if (fallback.length > 1) {
    return {
      points: fallback,
      reason: error || detail?.intraday.note || '分时暂不可用 · 显示最近报价',
    };
  }
  return { points: [], reason: error || detail?.intraday.note || '分时加载中' };
}
