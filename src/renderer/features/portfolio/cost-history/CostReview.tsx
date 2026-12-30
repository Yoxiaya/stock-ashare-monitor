import { useLayoutEffect, useRef, useState } from 'react';
import { amount, holdingPrice, int, percent, signedAmount, trend } from '@/renderer/format';
import type { CostSummary, CostPoint } from '@/shared/positions';
import { kinds } from '../portfolio-model';
import { buildPlot } from './plot';
import { useDailyPrices } from './useDailyPrices';
import { CostPlot, FillLabel } from './CostPlot';
import css from './history.module.css';

interface Props {
  summary: CostSummary;
  closed: boolean;
  large: boolean;
  symbol: string;
  end: string;
  profit: number | null;
}
function delta(change: number | null) {
  return (change != null && change > 0 ? '+' : '') + holdingPrice(change);
}

function Summary({ summary, closed, large, profit }: Props) {
  const { initial, final, change, changePct, trips, peak } = summary;
  return (
    <>
      <div className={css.summary}>
        <span>
          初始成本<b>{holdingPrice(initial)}</b>
        </span>
        <span>
          {closed ? '清仓前' : '当前成本'}
          <b>{holdingPrice(final)}</b>
        </span>
        <span>
          累计变化<b>{delta(change)}</b>
        </span>
        {large && (
          <>
            <span>
              变化比例<b>{percent(changePct)}</b>
            </span>
            <span>
              最高持仓<b>{int.format(peak)} 股</b>
            </span>
            <span>
              做 T 净收益<b className={trend(trips.net)}>{signedAmount(trips.net)}</b>
            </span>
            <span>
              {closed ? '清仓盈亏' : '持仓盈亏'}
              <b className={trend(profit)}>{signedAmount(profit)}</b>
            </span>
          </>
        )}
      </div>
      {summary.pending ? (
        <small>{closed ? '待补费用已按当前费率预估' : '含待补费用，暂按已记金额计算'}</small>
      ) : (
        summary.estimated && <small>含预估费用</small>
      )}
    </>
  );
}

interface ListProps {
  points: CostPoint[];
  active: number;
  large: boolean;
  focusRow: boolean;
  highlight: (index: number) => void;
}

function useActiveRow(active: number, focusRow: boolean) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-current=true]');
    if (!box || !row || focusRow) return;
    const header = box.querySelector<HTMLElement>('.' + css.head)?.offsetHeight ?? 0;
    if (
      row.offsetTop < box.scrollTop + header ||
      row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight
    )
      box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 });
  }, [active, focusRow]);
  return list;
}

function Changes({ points, active, large, focusRow, highlight }: ListProps) {
  const list = useActiveRow(active, focusRow);
  return (
    <div className={css.list} ref={list}>
      {large && (
        <div className={css.head}>
          <span>日期</span>
          <span>操作</span>
          <span>成交价</span>
          <span>费用</span>
          <span>操作后持股</span>
          <span>成本变化</span>
          <span>操作后成本</span>
        </div>
      )}
      {points.toReversed().map(({ trade, after, change, quantity }, reverseIndex) => {
        const index = points.length - reverseIndex - 1;
        return (
          <button
            key={trade.id}
            aria-current={index === active}
            onClick={() => highlight(index)}
            onMouseEnter={() => highlight(index)}
            onFocus={() => highlight(index)}
          >
            <span>{large ? trade.day : trade.day.slice(5)}</span>
            <span>
              {kinds[trade.kind]} {trade.quantity}股
            </span>
            {large && (
              <>
                <span>{holdingPrice(trade.price)}</span>
                <span>{amount(trade.fee)}</span>
                <span>{int.format(quantity)}</span>
              </>
            )}
            <span>{delta(change)}</span>
            <b>{after == null ? '清仓' : holdingPrice(after)}</b>
          </button>
        );
      })}
    </div>
  );
}

const MAX_ZOOM = 16;
function useDisplay() {
  const [price, setPrice] = useState(false);
  const [quantity, setQuantity] = useState(true);
  const [cost, setCost] = useState(true);
  const [zoom, setZoom] = useState(1);
  return { price, setPrice, quantity, setQuantity, cost, setCost, zoom, setZoom };
}

function Controls({ display, available }: { display: ReturnType<typeof useDisplay>; available: boolean }) {
  const { cost, setCost, price, setPrice, quantity, setQuantity, zoom, setZoom } = display;
  return (
    <div className={css.controls}>
      <label>
        <input
          type="checkbox"
          checked={cost || !available}
          disabled={!available}
          onChange={() => setCost(!cost)}
        />
        成本
      </label>
      <label>
        <input type="checkbox" checked={price} onChange={() => setPrice(!price)} />
        不复权收盘价
      </label>
      <label>
        <input type="checkbox" checked={quantity} onChange={() => setQuantity(!quantity)} />
        操作后持仓
      </label>
      <button disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>
        缩小
      </button>
      <button disabled={zoom === MAX_ZOOM} onClick={() => setZoom(zoom * 2)}>
        放大
      </button>
      <button onClick={() => setZoom(1)}>重置</button>
    </div>
  );
}

export function CostReview(props: Props) {
  const { summary, large, symbol, end } = props;
  const { points, peak } = summary;
  const display = useDisplay();
  const [selection, select] = useState({ index: points.length - 1, focusRow: true });
  const active = Math.min(selection.index, points.length - 1);
  const { bars, note } = useDailyPrices(symbol, points[0].trade.day, end, large && display.price);
  const cost = display.cost || !bars.length;
  const plot = buildPlot(points, bars, cost);
  const common = { active, large, focusRow: selection.focusRow };
  function highlight(index: number, focusRow: boolean) {
    if (index !== active || selection.focusRow !== focusRow) select({ index, focusRow });
  }
  return (
    <>
      <Summary {...props} />
      {large && <Controls display={display} available={!!bars.length} />}
      {note && <small>{note}</small>}
      <CostPlot
        {...common}
        plot={plot}
        cost={cost}
        peak={peak}
        quantity={large && display.quantity}
        zoom={display.zoom}
        highlight={index => highlight(index, false)}
      />
      <div className={css.readout}>
        <FillLabel point={points[active]} />
      </div>
      <Changes {...common} points={points} highlight={index => highlight(index, true)} />
    </>
  );
}
