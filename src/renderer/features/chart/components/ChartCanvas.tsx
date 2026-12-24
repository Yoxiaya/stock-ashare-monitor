import { ChartTooltip } from './ChartTooltip';
import { BarLegend } from './ChartLegend';

import type { ChartInstance } from '@/renderer/features/chart/hooks/useChartInstance';
import type { ChartReadout } from '@/renderer/features/chart/utils/readout';
import type { ChartPeriod } from '@/shared/kline';
interface CanvasProps {
  instance: ChartInstance;
  data: ChartReadout;
  period: ChartPeriod;
  symbol: string;
  showBar: boolean;
  crosshair: boolean;
}
export function ChartCanvas({ instance, data, period, symbol, showBar, crosshair }: CanvasProps) {
  const { hover, menu, containerRef, controllerRef } = instance;
  return (
    <div className="chart-plot">
      {showBar && <BarLegend data={data} period={period} symbol={symbol} />}
      <div className="chart-frame">
        {crosshair && hover && !menu && (
          <ChartTooltip data={data} period={period} symbol={symbol} hover={hover} />
        )}
        <div
          className="chart-panes"
          ref={containerRef}
          tabIndex={0}
          aria-label="K线图表"
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              controllerRef.current?.shiftVisible(-1);
            }
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              controllerRef.current?.shiftVisible(1);
            }
          }}
        />
      </div>
    </div>
  );
}
