import { useRef } from 'react';
import type { PointerEvent } from 'react';
import { minuteClock } from '@/renderer/format';
import type { ChartPeriod } from '@/shared/kline';
import type { ChartSeries } from '../types';
import type { ChartInstance } from '../hooks/useChartInstance';
import type { Endpoint, Interval, Measurement } from '../hooks/useMeasurement';
import { timeText } from '../utils/time';
import styles from './RangeMeasure.module.css';

function resultText({ start, end }: Interval, digits: number) {
  const delta = end.price - start.price;
  const sign = delta > 0 ? '+' : '';
  const prices =
    start.label + ' ' + start.price.toFixed(digits) + ' → ' + end.label + ' ' + end.price.toFixed(digits);
  return (
    prices +
    '　' +
    sign +
    delta.toFixed(digits) +
    ' (' +
    sign +
    ((delta / start.price) * 100).toFixed(2) +
    '%)'
  );
}

export function MeasureLegend({ measure, digits }: { measure: Measurement; digits: number }) {
  return (
    <div className="chart-legend">
      <button className="period-tab" onClick={measure.close} title="退出测量 (Esc)">
        × 退出测量
      </button>
      <span role="status">
        {measure.interval ? resultText(measure.interval, digits) : '按住左键拖动，测量区间涨跌幅'}
      </span>
    </div>
  );
}

export interface MeasureProps {
  instance: ChartInstance;
  series: ChartSeries;
  period: ChartPeriod;
  measure: Measurement;
}
function pickEndpoint({ instance, series, period }: MeasureProps, clientX: number): Endpoint | null {
  const controller = instance.controllerRef.current;
  if (!controller) return null;
  const { chart, container } = controller;
  const scale = chart.timeScale();
  const axis = chart.priceScale('left').width();
  const logical = scale.coordinateToLogical(clientX - container.getBoundingClientRect().left - axis);
  if (logical == null) return null;
  const index = Math.max(0, Math.min(controller.series.lastIndex, Math.round(logical)));
  const coordinate = scale.logicalToCoordinate(index as typeof logical);
  if (coordinate == null || coordinate < 0 || coordinate > scale.width()) return null;
  const x = container.offsetLeft + axis + coordinate;
  if (period === 'intraday') {
    const point = series.points[index];
    return point?.p > 0 ? { x, price: point.p, label: minuteClock.format(point.t) } : null;
  }
  const bar = series.bars[index];
  return bar?.close > 0 ? { x, price: bar.close, label: timeText(period, bar) } : null;
}

export function RangeMeasure(props: MeasureProps) {
  const start = useRef<Endpoint | null>(null);
  const { interval, setSelection, close } = props.measure;
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = pickEndpoint(props, event.clientX);
    if (!point) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    start.current = point;
    setSelection({ start: point, end: point });
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!start.current || !event.isPrimary) return;
    const end = pickEndpoint(props, event.clientX);
    if (end) setSelection({ start: start.current, end });
  }
  return (
    <div
      className={styles.surface}
      aria-label="区间测量"
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={event => {
        move(event);
        start.current = null;
      }}
      onLostPointerCapture={() => {
        start.current = null;
      }}
      onContextMenu={event => {
        event.preventDefault();
        close();
      }}
    >
      {interval && (
        <div
          className={styles.band}
          style={{
            left: Math.min(interval.start.x, interval.end.x),
            width: Math.abs(interval.end.x - interval.start.x),
          }}
        />
      )}
    </div>
  );
}
