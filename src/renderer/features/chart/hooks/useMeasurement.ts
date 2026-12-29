import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { ChartController } from '../core/ChartController';

export interface Endpoint {
  x: number;
  price: number;
  label: string;
}
export interface Interval {
  start: Endpoint;
  end: Endpoint;
}

export function useMeasurement(controllerRef: RefObject<ChartController | null>) {
  const [active, setActive] = useState(false);
  const [interval, setSelection] = useState<Interval | null>(null);
  useLayoutEffect(() => {
    const controller = controllerRef.current;
    if (!active || !controller) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setActive(false);
    };
    // 选区使用屏幕坐标，视口变化后避免旧标线指向另一根蜡烛。
    const reset = () => setSelection(null);
    const scale = controller.chart.timeScale();
    scale.subscribeVisibleLogicalRangeChange(reset);
    scale.subscribeSizeChange(reset);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('keydown', escape, true);
      scale.unsubscribeVisibleLogicalRangeChange(reset);
      scale.unsubscribeSizeChange(reset);
    };
  }, [active, controllerRef]);
  function start() {
    setSelection(null);
    setActive(true);
  }
  return { active, interval, setSelection, start, close: () => setActive(false) };
}
export type Measurement = ReturnType<typeof useMeasurement>;
