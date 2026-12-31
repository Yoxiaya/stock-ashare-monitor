import { RangeMeasure, type MeasureProps } from './RangeMeasure';
import { TradeTooltip } from './TradeTooltip';
import { ChartTooltip } from './ChartTooltip';
import { BarLegend } from './ChartLegend';

import type { ChartReadout } from '@/renderer/features/chart/utils/readout';

interface CanvasProps extends MeasureProps {
  placement?: import('react').ReactNode;
  data: ChartReadout;

  symbol: string;
  showBar: boolean;
  crosshair: boolean;
}
export function ChartCanvas(props: CanvasProps) {
  const { instance, data, period, symbol, showBar, crosshair, measure } = props;
  const { menu, containerRef, controllerRef } = instance;
  const hover = measure.active || props.placement ? null : instance.hover;
  return (
    <div className="chart-plot">
      {showBar && <BarLegend data={data} period={period} symbol={symbol} />}
      <div className="chart-frame">
        {props.placement}
        {measure.active && <RangeMeasure {...props} />}
        {hover && !menu && data.markerDetail ? (
          <TradeTooltip detail={data.markerDetail} hover={hover} />
        ) : (
          crosshair &&
          hover &&
          !menu && <ChartTooltip data={data} period={period} symbol={symbol} hover={hover} />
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
