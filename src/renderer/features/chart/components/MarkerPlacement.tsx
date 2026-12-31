import { useEffect, useState, useRef } from 'react';
import { chinaClock, type Mode, type IntradayPoint } from '@/shared/domain';
import type { Trade } from '@/shared/positions';
import { holdingPrice, minuteClock } from '@/renderer/format';
import { run, notify } from '@/renderer/store/store';
import type { ChartInstance } from '../hooks/useChartInstance';
import { palette } from '../core/theme';
import css from './MarkerPlacement.module.css';

interface Props {
  trade: Trade;
  symbol: string;
  mode: Mode;
  points: IntradayPoint[];
  instance: ChartInstance;
  cancel: () => void;
}
function snap({ instance, trade, points }: Props, clientX: number) {
  const controller = instance.controllerRef.current;
  if (!controller) return;
  const { container, chart, series } = controller;
  const scale = chart.timeScale();
  const axis = chart.priceScale('left').width();
  const logical = scale.coordinateToLogical(clientX - container.getBoundingClientRect().left - axis);
  if (logical == null) return;
  const index = Math.max(0, Math.min(points.length - 1, Math.round(logical)));
  const point = points[index];
  if (!point || !(point.p > 0) || point.t > Date.now() || chinaClock(point.t).date !== trade.day) return;
  const pixel = scale.logicalToCoordinate(index as typeof logical);
  const y = series.main?.priceToCoordinate(point.p);
  if (pixel == null || pixel < 0 || pixel > scale.width() || y == null) return;
  return { point, x: container.offsetLeft + axis + pixel, y };
}
function useCancelPlacement(cancel: () => void) {
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      cancel();
    }
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [cancel]);
}
export function MarkerPlacement(props: Props) {
  const { trade, cancel } = props;
  const [target, move] = useState<ReturnType<typeof snap>>();
  const place = usePlaceTrade(props);
  const buy = trade.kind === 'buy';
  return (
    <div
      className={css.surface}
      aria-label="重新定位交易"
      onPointerMove={event => move(snap(props, event.clientX))}
      onClick={event => void place(event.clientX)}
      onContextMenu={event => {
        event.preventDefault();
        cancel();
      }}
    >
      <div className={css.hint}>
        {target
          ? minuteClock.format(target.point.t) + ' 行情 ' + holdingPrice(target.point.p)
          : '移动鼠标，点击定位'}{' '}
        · 成交 {holdingPrice(trade.price)} · Esc
      </div>
      {target && (
        <>
          <i className={css.guide} style={{ left: target.x }} />
          <b
            data-side={buy ? 'B' : 'S'}
            style={{ left: target.x, top: target.y, color: buy ? palette.buy : palette.sell }}
          >
            {buy ? 'B' : 'S'}
          </b>
        </>
      )}
    </div>
  );
}

function usePlaceTrade(props: Props) {
  const { trade, symbol, mode, cancel } = props;
  const busy = useRef(false);
  useCancelPlacement(cancel);
  async function place(clientX: number) {
    const selection = snap(props, clientX);
    if (!selection || busy.current) return;
    busy.current = true;
    const error = await run({
      type: 'position',
      action: 'locate',
      tradeId: trade.id,
      mode,
      symbol,
      markerAt: selection.point.t,
    });
    busy.current = false;
    if (error) return notify(error);
    cancel();
    notify('已更新图上位置，流水时间未变');
  }
  return place;
}
