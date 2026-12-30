import { amount, signedAmount, trend } from '@/renderer/format';
import type { ProfitReport } from '@/shared/positions';
import css from './analysis.module.css';

const ratio = (pct: number | null) => (pct === null ? '—' : pct.toFixed(1) + '%');
type Props = { report: ProfitReport };
function Value({ value }: { value: number | null }) {
  return <b className={trend(value)}>{signedAmount(value)}</b>;
}
export function Overview({ report, large }: { report: ProfitReport; large: boolean }) {
  const { summary } = report;
  return (
    <div className={css.overview}>
      <div className={css.primary}>
        <small>累计盈亏（元）</small>
        <Value value={summary.total} />
      </div>
      <div>
        <small>盈利 / 亏损 / 持平</small>
        <b>
          {summary.wins} / {summary.losses} / {summary.flat} 天
        </b>
      </div>
      <div title="盈利天数 ÷ 非持平天数">
        <small>日胜率</small>
        <b>{ratio(summary.winRate)}</b>
      </div>
      {large && (
        <>
          <div>
            <small>日均盈亏</small>
            <Value value={summary.average} />
          </div>
          <div title="从区间起点或此后累计盈亏高点到后续低点的最大下降金额">
            <small>最大回撤（元）</small>
            <Value value={summary.drawdown} />
          </div>
          <div title="按有记录的日期统计，持平中断连续天数">
            <small>最长连盈 / 连亏</small>
            <b>
              {summary.longestWin} / {summary.longestLoss} 天
            </b>
          </div>
        </>
      )}
      {!large && <CompactTotals report={report} />}
    </div>
  );
}

export function TradingStats({ report }: Props) {
  const { fees, buy, sell } = report;
  return (
    <section className={css.block}>
      <h3>
        交易统计 <small>{fees.count} 笔</small>
      </h3>
      <div className={css.row}>
        买入 · {buy.count} 笔 <b>{amount(buy.turnover)}</b>
      </div>
      <div className={css.row}>
        卖出 · {sell.count} 笔 <b>{amount(sell.turnover)}</b>
      </div>
      <div className={css.row}>
        交易费用 <b>{amount(fees.total)}</b>
      </div>
      <div className={css.pairs}>
        <span>佣金 {amount(fees.commission)}</span>
        <span>印花税 {amount(fees.stampDuty)}</span>
        <span>过户费 {amount(fees.transfer)}</span>
        <span>未拆分 {amount(fees.unallocated)}</span>
      </div>
      <small>
        预估 {fees.estimatedCount} 笔 · 待补 {fees.pending} 笔 · 已按流水计费
      </small>
    </section>
  );
}

type Stats = ProfitReport['trips'];
function Direction({ title, stats }: { title: string; stats: Stats }) {
  return (
    <div className={css.row}>
      <span>
        {title} · {stats.count} 次
      </span>
      <span>{ratio(stats.winRate)}</span>
      <Value value={stats.net} />
    </div>
  );
}
export function TripStats({ report }: Props) {
  const { trips, forward, reverse } = report;
  return (
    <section className={css.block}>
      <h3>
        做 T 分析{' '}
        <small>
          {trips.approximate && '含估算 · '}
          {trips.count} 次
        </small>
      </h3>
      {!trips.count ? (
        <p>区间内暂无同日配对交易</p>
      ) : (
        <>
          <TripSummary trips={trips} />
          <hr />
          <Direction title="正 T" stats={forward} />
          <Direction title="反 T" stats={reverse} />
          <small>同股同日同方向合并，胜率含持平组。净收益已扣配对费用。</small>
        </>
      )}
    </section>
  );
}

function CompactTotals({ report }: Props) {
  const { fees, trips } = report;
  return (
    <>
      <div>
        <small>交易费用{(fees.pending > 0 || fees.estimatedCount > 0) && ' *'}</small>
        <b>{amount(fees.total)}</b>
      </div>
      <div>
        <small>做 T 净收益{trips.approximate && ' *'}</small>
        <Value value={trips.net} />
      </div>
    </>
  );
}
function TripSummary({ trips }: { trips: Stats }) {
  return (
    <>
      <div className={css.row}>
        净收益
        <Value value={trips.net} />
      </div>
      <div className={css.row}>
        毛收益
        <Value value={trips.gross} />
      </div>
      <div className={css.row}>
        分摊费用<b>{amount(trips.fees)}</b>
      </div>
      <div className={css.row}>
        盈利 / 亏损 / 持平
        <b>
          {trips.wins} / {trips.losses} / {trips.count - trips.wins - trips.losses}
        </b>
      </div>
      <div className={css.row}>
        胜率<b>{ratio(trips.winRate)}</b>
      </div>
      <div className={css.row}>
        平均每次
        <Value value={trips.average} />
      </div>
      <div className={css.row}>
        最大盈利
        <Value value={trips.best} />
      </div>
      <div className={css.row}>
        最大亏损
        <Value value={trips.worst} />
      </div>
    </>
  );
}
