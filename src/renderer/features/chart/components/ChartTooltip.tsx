import type { ChartHover } from '@/renderer/features/chart/types';
import { priceDigits } from '@/shared/domain';
import type { ChartPeriod } from '@/shared/kline';
import { holdingPrice, amount, minuteClock, percent } from '@/renderer/format';
import type { ChartReadout } from '@/renderer/features/chart/utils/readout';
import { timeText } from '@/renderer/features/chart/utils/time';
interface ReadoutProps {
  data: ChartReadout;
  period: ChartPeriod;
  symbol: string;
}
const BASE_HEIGHT = 66;
const ROW_HEIGHT = 18;
const POINTER_GAP = 10;

function tooltipStyle(hover: ChartHover, data: ChartReadout) {
  const tradeRows = Number(!!data.bucket?.buy) + Number(!!data.bucket?.sell);
  const costRows = data.costChange
    ? 1 + Number(data.costChange.pct != null) + Number(data.historicalCost != null)
    : 0;
  const additionalRows = tradeRows + data.hoveredIndicators.length + costRows;
  const height = BASE_HEIGHT + additionalRows * ROW_HEIGHT;
  return bubblePosition(hover, height);
}
export function bubblePosition({ x, y, left }: ChartHover, height: number) {
  return {
    left: left ? undefined : 'min(' + (x + POINTER_GAP) + 'px, 100% - var(--bubble-width))',
    right: left ? 'min(100% - ' + (x - POINTER_GAP) + 'px, 100% - var(--bubble-width))' : undefined,
    top: 'clamp(3px, ' + (y - height / 2) + 'px, 100% - ' + height + 'px - 3px)',
  };
}

function CostDetails({ change }: { change: ChartReadout['costChange'] }) {
  if (!change) return null;
  return (
    <>
      <span>
        距成本
        <b>
          {change.delta > 0 ? '+' : ''}
          {holdingPrice(change.delta)}
        </b>
      </span>
      {change.pct != null && (
        <span>
          成本收益<b>{percent(change.pct)}</b>
        </span>
      )}
    </>
  );
}
export function ChartTooltip({ data, period, symbol, hover }: ReadoutProps & { hover: ChartHover }) {
  const { currentBar, currentPoint, currentChange, changeColor, bucket, hoverPrice } = data;
  const digits = priceDigits(symbol);
  if (hoverPrice == null) return null;
  return (
    <div
      className={
        data.costChange || bucket || data.hoveredIndicators.length
          ? 'chart-readout with-details'
          : 'chart-readout'
      }
      role="tooltip"
      style={tooltipStyle(hover, data)}
    >
      <span className="readout-time">
        {currentBar ? timeText(period, currentBar) : currentPoint && minuteClock.format(currentPoint.t)}
      </span>
      <span>
        {currentBar?.completed ? '收盘' : '价格'}
        <b>{hoverPrice.toFixed(digits)}</b>
      </span>
      <span>
        {period === 'intraday' || period === '1d' ? '涨跌幅' : '较前柱'}
        <b style={{ color: changeColor }}>{percent(currentChange?.pct ?? null)}</b>
      </span>
      {data.historicalCost != null && (
        <span>
          当时成本<b>{holdingPrice(data.historicalCost)}</b>
        </span>
      )}
      <CostDetails change={data.costChange} />
      {data.hoveredIndicators.map(item => (
        <span key={item.label}>
          {item.label === 'VOL' ? '成交量' : item.label}
          <b style={{ color: item.color }}>{item.value}</b>
        </span>
      ))}
      {bucket?.buy && (
        <span>
          买 {bucket.buy.quantity} 股<b>{amount(bucket.buy.cash / bucket.buy.quantity, symbol)}</b>
        </span>
      )}
      {bucket?.sell && (
        <span>
          卖 {bucket.sell.quantity} 股<b>{amount(bucket.sell.cash / bucket.sell.quantity, symbol)}</b>
        </span>
      )}
    </div>
  );
}
