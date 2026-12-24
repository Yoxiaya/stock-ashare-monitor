import { useCallback, useRef, useState } from 'react';

import type { LogicalRange } from 'lightweight-charts';
import { ChartController } from '@/renderer/features/chart/core/ChartController';

// 用距末根的偏移记录缩放与滚动位置，避免补入历史数据后索引错位。
const viewports = new Map<string, { from: number; to: number }>();

const MAX_VIEWPORTS = 30;
const PREFETCH_BARS = 30;
const COMPACT_VIEW_WIDTH = 900;
const LATEST_BAR_TOLERANCE = 0.5;
export function useChartViewport(viewportKey: string, isExpanded: boolean, loadOlder: () => Promise<void>) {
  const restored = useRef(false);
  const [showLatest, setShowLatest] = useState(false);
  const onRange = useCallback(
    (range: LogicalRange | null, lastIndex: number) => {
      if (
        restored.current &&
        range &&
        lastIndex >= 0 &&
        (isExpanded || window.innerWidth < COMPACT_VIEW_WIDTH)
      ) {
        viewports.delete(viewportKey);
        viewports.set(viewportKey, { from: range.from - lastIndex, to: range.to - lastIndex });
        if (viewports.size > MAX_VIEWPORTS) viewports.delete(viewports.keys().next().value!);
      }
      // 离开最新区域时显示「回到最新」。
      setShowLatest(!!range && lastIndex >= 0 && range.to < lastIndex - LATEST_BAR_TOLERANCE);

      if (range && range.from <= PREFETCH_BARS) void loadOlder();
    },
    [viewportKey, isExpanded, loadOlder],
  );
  const restoreViewport = useCallback(
    (controller: ChartController, lastIndex: number) => {
      if (lastIndex < 0 || restored.current) return;
      const saved = viewports.get(viewportKey);
      restored.current = true;
      if (saved && saved.to + lastIndex >= 0) {
        controller.chart
          .timeScale()
          .setVisibleLogicalRange({ from: saved.from + lastIndex, to: saved.to + lastIndex });
      }
    },
    [viewportKey],
  );
  return { onRange, restoreViewport, showLatest };
}
