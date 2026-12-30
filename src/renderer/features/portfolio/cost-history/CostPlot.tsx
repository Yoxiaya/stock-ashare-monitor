import { useLayoutEffect, useRef, type PointerEvent } from 'react';
import { holdingPrice, int, minuteClock } from '@/renderer/format';
import type { CostPoint } from '@/shared/positions';
import type { Plot } from './plot';
import { kinds } from '../portfolio-model';
import css from './history.module.css';

interface Props {
  plot: Plot;
  peak: number;
  quantity: boolean;
  cost: boolean;
  zoom: number;
  active: number;
  focusRow: boolean;
  highlight: (index: number) => void;
  large: boolean;
}

export function FillLabel({ point }: { point: CostPoint }) {
  const { trade, after } = point;
  return (
    <span>
      {trade.day.slice(5)} {trade.kind !== 'opening' && minuteClock.format(trade.at)} · {kinds[trade.kind]}{' '}
      {int.format(trade.quantity)}股 × {holdingPrice(trade.price)} →{' '}
      {after == null ? '清仓' : holdingPrice(after)}
    </span>
  );
}

function Traces({ plot, cost, quantity, peak }: Pick<Props, 'plot' | 'cost' | 'quantity' | 'peak'>) {
  const pricePath = plot.prices.map(price => price.x + ',' + price.y).join(' ');
  const width = Math.min(3, 48 / plot.fills.length);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {plot.ticks.map(tick => (
        <path className={css.grid} key={tick.y} d={'M0 ' + tick.y + ' H100'} />
      ))}
      {quantity &&
        plot.fills.map(({ x, point }) => {
          const height = (point.quantity / peak) * 18;
          return (
            <rect key={point.trade.id} x={x - width / 2} y={100 - height} width={width} height={height} />
          );
        })}
      {plot.prices.length === 1 && (
        <path className={css.price} d={'M' + plot.prices[0].x + ' ' + plot.prices[0].y + ' h-1'} />
      )}
      <polyline className={css.price} points={pricePath} />
      {cost && <path className={css.cost} d={plot.costPath} />}
    </svg>
  );
}

function Markers({ plot, active, large, zoom }: Props) {
  const minGap = (large ? 3 : 9) / zoom;
  let previous = -Infinity;
  return plot.fills.map(({ point, x, y }, index) => {
    const selected = active === index;
    const letter = { opening: '建', buy: 'B', sell: 'S' }[point.trade.kind];
    const showLabel = selected || (x - previous >= minGap && Math.abs(x - plot.fills[active].x) >= minGap);
    if (showLabel) previous = x;
    return (
      <span
        key={point.trade.id}
        className={css.dot}
        data-active={selected}
        data-side={point.trade.kind}
        style={{ left: x + '%', top: y + '%' }}
      >
        {showLabel && <b>{letter}</b>}
      </span>
    );
  });
}

function nearest<T extends { x: number }>(points: T[], x: number) {
  return points.reduce((best, point) => (Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best));
}

function usePlotViewport(x: number, focusRow: boolean, zoom: number) {
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box || !focusRow) return;
    const left = (box.scrollWidth * x) / 100;
    if (left < box.scrollLeft || left > box.scrollLeft + box.clientWidth)
      box.scrollTo({ left: left - box.clientWidth / 2 });
  }, [x, focusRow, zoom]);
  return viewport;
}

export function CostPlot(props: Props) {
  const { plot, active, focusRow, zoom, highlight, cost } = props;
  const cursor = plot.fills[active];
  const viewport = usePlotViewport(cursor.x, focusRow, zoom);
  function inspect(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) * 100) / bounds.width;
    highlight(plot.fills.indexOf(nearest(plot.fills, x)));
  }
  const first = plot.fills[0].point.trade.day;
  const last = [plot.prices.at(-1)?.bar.tradingDate ?? '', plot.fills.at(-1)!.point.trade.day].toSorted()[1];
  return (
    <div className={css.plot}>
      <div className={css.axis}>
        {plot.ticks.map(tick => (
          <small key={tick.y} style={{ top: tick.y + '%' }}>
            {holdingPrice(tick.price)}
          </small>
        ))}
      </div>
      <div ref={viewport} className={css.viewport}>
        <div
          className={css.canvas}
          style={{ width: zoom * 100 + '%' }}
          onPointerMove={inspect}
          onPointerDown={inspect}
        >
          <Traces {...props} />
          {cost && <Markers {...props} />}
          <i className={css.cursor} style={{ left: cursor.x + '%' }} />
          {plot.prices.map(({ x, y, bar }) => (
            <i
              key={bar.time}
              className={css.close}
              style={{ left: x + '%', top: y + '%' }}
              title={bar.tradingDate + ' 收盘 ' + holdingPrice(bar.close)}
            />
          ))}
        </div>
      </div>
      <div className={css.dates}>
        <span>{first}</span>
        {last !== first && <span>{last}</span>}
      </div>
    </div>
  );
}
