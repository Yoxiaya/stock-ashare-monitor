import { chinaClock, type Quote } from '@/shared/domain';
import { holdingReport, reviewRound, type PositionBook, type HoldingRound } from '@/shared/positions';
import { amount, percent, signedAmount, trend } from '@/renderer/format';
import { useDailyPrices } from '../cost-history/useDailyPrices';
import { ProfitCurve } from './ProfitCurve';
import css from './review.module.css';

function Profit({ value }: { value: number | null }) {
  return <b className={trend(value)}>{signedAmount(value)}</b>;
}

function Rounds({ report }: { report: ReturnType<typeof holdingReport> }) {
  const { cycles, total } = report;
  const approximate = cycles.some(item => item.estimated || item.pending);
  return (
    <details className={css.details}>
      <summary>
        历次持仓 · {cycles.length} 轮　合计 {approximate ? '约 ' : ''}
        <Profit value={total} />
      </summary>
      {cycles.map(item => (
        <div className={css.line} key={item.id}>
          <span>
            第{item.number}轮 · {item.start} · {item.days}天
          </span>
          <span>
            {item.pending ? '待补 ' : item.estimated ? '预估 ' : ''}
            <Profit value={item.net} />
          </span>
        </div>
      ))}
    </details>
  );
}

function Metrics({ cycle, review }: { cycle: HoldingRound; review: ReturnType<typeof reviewRound> }) {
  const { range, giveback, buys, sells, trips } = review;
  return (
    <div className={css.metrics}>
      <span title={range?.high.day}>
        最高盈亏
        <Profit value={range?.high.net ?? null} />
      </span>
      <span title={range?.low.day}>
        最低盈亏
        <Profit value={range?.low.net ?? null} />
      </span>
      <span>
        最大回撤<b>{percent(range?.drawdown ?? null)}</b>
      </span>
      <span>
        高点回吐<b>{amount(giveback)}</b>
      </span>
      <span>
        买入 / 卖出
        <b>
          {buys} / {sells} 笔
        </b>
      </span>
      <span>
        交易费用<b>{amount(cycle.fees)}</b>
      </span>
      <span>
        做 T · {trips.count} 组<Profit value={trips.net} />
      </span>
      <span>
        采样交易日<b>{review.points.length || '—'}</b>
      </span>
    </div>
  );
}

interface Props {
  book: PositionBook;
  cycleId: string;
  quote?: Quote;
}
export function HoldingReview({ book, cycleId, quote }: Props) {
  const today = chinaClock(Date.now()).date;
  const report = holdingReport(book, today, quote);
  const cycle = report.cycles.find(item => item.id === cycleId) ?? report.cycles[0];
  const { bars, note } = useDailyPrices(book.symbol, cycle.start, cycle.end, true);
  const review = reviewRound(cycle, bars);
  return (
    <>
      <div className={css.head}>
        <div>
          {cycle.closed ? '清仓盈亏' : '本轮盈亏'}
          {cycle.pending ? ' · 费用待补' : cycle.estimated ? ' · 含预估' : ''}
          <Profit value={cycle.net} />
        </div>
        <div>
          {cycle.opening ? '期初录入' : '首次建仓'} {cycle.start}
          <br />
          {cycle.closed ? '已清仓' : '持仓中'} · {cycle.days} 天
        </div>
      </div>
      {!cycle.closed && cycle.net == null && <small>缺少有效报价，当前盈亏暂不可用</small>}
      {cycle.quoteDay && cycle.quoteDay < today && cycle.net != null && (
        <small>本轮盈亏按 {cycle.quoteDay} 的报价计算</small>
      )}
      <ProfitCurve points={review.points} />
      {note && <small>{note}</small>}
      <Metrics cycle={cycle} review={review} />
      <Rounds report={report} />
      <details className={css.details}>
        <summary>统计说明</summary>
        含首尾自然日，期初从录入日起算，不计为买入。持股归零后再买另算一轮。
        每日以不复权收盘价计算，报价日取最新价，清仓日取实际结算。仅统计有数据的日期，不含盘中极值。
        高点回吐为最高盈亏减本轮盈亏。最大回撤按最大净投入加累计盈亏，从前高到后续低点计算。 同日同方向做 T
        合并一组，收益已计入本轮。持仓中待补费用沿用流水，清仓后按费率估算。
      </details>
    </>
  );
}
