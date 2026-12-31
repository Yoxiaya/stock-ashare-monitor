import type { MarkerDetail } from '@/shared/positions';
import { timeSource, pairedNet } from '@/shared/positions';
import { amount, holdingPrice, int, minuteClock, signedAmount, trend } from '@/renderer/format';
import type { ChartHover } from '../types';
import { palette } from '../core/theme';
import { bubblePosition } from './ChartTooltip';
import ui from './TradeTooltip.module.css';

const FILL_HEIGHT = 144;
const PAIRED_HEIGHT = 186;
function tradeTime({ first, last, count }: MarkerDetail) {
  if (count === 1) return first.day.slice(5) + ' ' + minuteClock.format(first.timing?.at ?? first.at);
  const range = first.day === last.day ? first.day.slice(5) : first.day.slice(5) + '–' + last.day.slice(5);
  return range + ' · ' + count + '笔';
}
function PairRows({ detail }: { detail: MarkerDetail }) {
  const { pair, first } = detail;
  if (!pair) return null;
  const net = pairedNet(pair);
  return (
    <>
      <span className={ui.pair}>
        {first.kind === 'buy' ? '配对卖出' : '配对买入'}
        <b>
          {int.format(pair.quantity)} 股 × {holdingPrice(pair.cash / pair.quantity)}
        </b>
      </span>
      <span>
        {pair.estimated ? '做 T 预估' : '做 T 净盈亏'}
        <strong className={trend(net)}>{signedAmount(net)}</strong>
      </span>
    </>
  );
}

export function TradeTooltip({ detail, hover }: { detail: MarkerDetail; hover: ChartHover }) {
  const { first, quantity, cash, fee, pending, estimated, count, averageAfter, pair } = detail;
  const buy = first.kind === 'buy';
  const height = pair ? PAIRED_HEIGHT : FILL_HEIGHT;
  return (
    <div
      role="tooltip"
      aria-label="交易详情"
      className={'chart-readout ' + ui.card}
      style={bubblePosition(hover, height)}
    >
      <span>
        <strong style={{ color: buy ? palette.buy : palette.sell }}>{buy ? '买入' : '卖出'}</strong>
        {tradeTime(detail)}
      </span>
      <span>
        {count === 1 ? '成交价' : '成交均价'}
        <b>{holdingPrice(cash / quantity)}</b>
      </span>
      <span>
        成交数量<b>{int.format(quantity)} 股</b>
      </span>
      <span>
        成交金额<b>{amount(cash)}</b>
      </span>
      <span>
        {estimated && !pending ? '预估费用' : '手续费'}
        <b>{pending ? '待补' : amount(fee)}</b>
      </span>
      <span>
        {count === 1 ? '交易后成本' : '末笔后成本'}
        <b>{averageAfter == null ? '已清仓' : holdingPrice(averageAfter)}</b>
      </span>
      {count === 1 && (
        <span>
          时间来源<b>{timeSource(first)}</b>
        </span>
      )}
      <PairRows detail={detail} />
    </div>
  );
}
