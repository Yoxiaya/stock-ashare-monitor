import { useEffect, useState } from 'react';
import { mergeBars, type CandleBar } from '@/shared/kline';

const PAGE_SIZE = 370;
interface Result {
  bars: CandleBar[];
  note: string;
}

async function loadPrices(symbol: string, start: string, end: string, signal: AbortSignal): Promise<Result> {
  let bars: CandleBar[] = [];
  let before: number | undefined;
  while (!signal.aborted) {
    const response = await window.desktop.run({
      type: 'kline-data',
      costComparison: true,
      query: { symbol, period: '1d', adjustment: 'none', count: PAGE_SIZE, before },
    });
    const page = response.klinePage;
    if (!page || page.status !== 'ready')
      return { bars: [], note: response.error || page?.note || '历史行情不可用' };
    bars = mergeBars(bars, page.bars);
    const oldest = bars[0];
    if (!oldest || !page.hasMore || oldest.tradingDate <= start || oldest.time === before) break;
    before = oldest.time;
  }
  const range = bars.filter(bar => bar.tradingDate >= start && bar.tradingDate <= end && bar.completed);
  const note = !range.length
    ? '本轮暂无已收盘日线'
    : bars[0].tradingDate > start
      ? '仅显示可用的历史行情'
      : '';
  return { bars: range, note };
}

export function useDailyPrices(symbol: string, start: string, end: string, enabled: boolean) {
  const [result, setResult] = useState<Result & { key: string }>();
  const key = [symbol, start, end].join('/');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function fetchPrices() {
      try {
        const prices = await loadPrices(symbol, start, end, controller.signal);
        if (!controller.signal.aborted) setResult({ ...prices, key });
      } catch {
        if (!controller.signal.aborted)
          setResult({ key, bars: [], note: '历史行情加载失败，请重新进入页面重试' });
      }
    }
    void fetchPrices();
    return () => controller.abort();
  }, [enabled, key, symbol, start, end]);
  if (!enabled) return { bars: [], note: '' };
  return result?.key === key ? result : { bars: [], note: '加载不复权日线…' };
}
