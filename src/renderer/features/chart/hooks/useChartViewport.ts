import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogicalRange } from 'lightweight-charts';
import type { ChartController } from '../core/ChartController';
import {
  captureViewport,
  readViewport,
  resolveViewport,
  saveViewport,
  viewportDay,
  LATEST_BAR_TOLERANCE,
} from '../utils/viewport';

const PREFETCH_BARS = 30;
const SAVE_DELAY_MS = 300;
export function useChartViewport(key: string | null, intraday: boolean) {
  const [saved] = useState(() => readViewport(key));
  const current = useRef<{ times: number[]; day: string } | null>(null);
  const [showLatest, setShowLatest] = useState(false);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const scheduleSave = useViewportWriter(key);
  const onRange = useCallback(
    (range: LogicalRange | null, lastIndex: number) => {
      setShowLatest(!!range && lastIndex >= 0 && range.to < lastIndex - LATEST_BAR_TOLERANCE);
      const data = current.current;
      if (!key || !range || !data || lastIndex !== data.times.length - 1 || lastIndex < 1) return;
      scheduleSave(captureViewport(range, data.times, data.day));
    },
    [key, scheduleSave],
  );
  const restoreViewport = useCallback(
    (controller: ChartController, times: number[]) => {
      if (!key || times.length < 2) return;
      const day = viewportDay(times, intraday);
      const first = !current.current;
      const previousDay = current.current?.day ?? saved?.day;
      if (previousDay && day !== previousDay) scheduleSave(null);
      current.current = { day, times };
      if (!first) return;
      const range = resolveViewport(saved, times, day);
      // 等首帧的自动适配和副图布局结束，防止覆盖保存的缩放。
      if (range)
        frame.current = requestAnimationFrame(() => {
          if (current.current?.day === day) controller.chart.timeScale().setVisibleLogicalRange(range);
        });
    },
    [key, intraday, saved, scheduleSave],
  );
  const historyCount = saved ? Math.ceil(-saved.from) + PREFETCH_BARS : 0;
  return { onRange, restoreViewport, showLatest, historyCount };
}

export function useRangePrefetch(
  onRange: ReturnType<typeof useChartViewport>['onRange'],
  loadOlder: () => Promise<void>,
) {
  return useCallback(
    (range: LogicalRange | null, lastIndex: number) => {
      onRange(range, lastIndex);
      if (range && range.from <= PREFETCH_BARS) void loadOlder();
    },
    [loadOlder, onRange],
  );
}

function useViewportWriter(key: string | null) {
  const pending = useRef<ReturnType<typeof captureViewport> | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (key && pending.current !== undefined) saveViewport(key, pending.current);
    pending.current = undefined;
  }, [key]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  return useCallback(
    (view: ReturnType<typeof captureViewport>) => {
      pending.current = view;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );
}
