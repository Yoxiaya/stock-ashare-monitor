import { amount, percent, signedAmount, trend } from '@/renderer/format';
import type { ProfitPoint, ProfitReport } from '@/shared/positions';
import { useProfitChart } from './useProfitChart';
import { useAnalysis, changeAnalysis } from './useAnalysis';
import css from './analysis.module.css';

function PointInfo({ point, left }: { point: ProfitPoint; left: boolean }) {
  return (
    <div role="tooltip" className={css.tooltip} style={left ? { left: 4 } : { right: 4 }}>
      <b>
        {point.day} {(!point.closed || point.approximate) && '· 估算'}
      </b>
      <span>
        当日 {signedAmount(point.daily)}　{percent(point.pct)}
      </span>
      <span>累计 {signedAmount(point.total)}</span>
      <span>
        费用 {amount(point.fees)}　做 T {signedAmount(point.net)}
      </span>
    </div>
  );
}
function DayBreakdown({ point, close }: { point: ProfitPoint; close: () => void }) {
  return (
    <div className={css.day} aria-label="当日明细">
      <div className={css.row}>
        <b>
          {point.day} {(!point.closed || point.approximate) && '· 估算'}
        </b>
        <strong className={trend(point.daily)}>
          {signedAmount(point.daily)} {percent(point.pct)}
        </strong>
        <button onClick={close} aria-label="收起当日明细">
          ×
        </button>
      </div>
      {point.items.map(item => (
        <div className={css.row} key={item.symbol}>
          <span>{item.name || item.symbol}</span>
          <b className={trend(item.daily)}>{signedAmount(item.daily)}</b>
        </div>
      ))}
      <small>
        费用 {amount(point.fees)}　做 T 净收益 {signedAmount(point.net)}
      </small>
    </div>
  );
}
export function ProfitChart({ report, large }: { report: ProfitReport; large: boolean }) {
  const daily = useAnalysis(store => store.daily);
  const { points, summary } = report;
  const { ref, hover, selected, select } = useProfitChart(points, daily, large);
  const point = hover && points[hover.index];
  return (
    <div className={css.chart}>
      <div className={css.row}>
        <small>
          已记 {points.length} 天{summary.estimates > 0 && ' · 估算 ' + summary.estimates + ' 天'}
        </small>
        <div className={css.switches}>
          <button aria-pressed={!daily} onClick={() => changeAnalysis({ daily: false })}>
            累计
          </button>
          <button aria-pressed={daily} onClick={() => changeAnalysis({ daily: true })}>
            每日
          </button>
        </div>
      </div>
      {points.length ? (
        <div className={css.plot}>
          <div className={css.canvas} ref={ref} aria-label={daily ? '每日盈亏柱状图' : '累计盈亏曲线'} />
          {point && <PointInfo point={point} left={hover.left} />}
        </div>
      ) : (
        <p>区间内暂无盈亏记录</p>
      )}
      {large && points.length > 0 && (
        <div className={css.row}>
          {(
            [
              ['最大盈利', summary.best],
              ['最大亏损', summary.worst],
            ] as const
          ).map(([title, entry]) => (
            <button key={title} disabled={!entry} onClick={() => entry && select(entry.day)}>
              {title} {entry?.day.slice(5)}{' '}
              <b className={trend(entry?.daily ?? null)}>{signedAmount(entry?.daily ?? null)}</b>
            </button>
          ))}
        </div>
      )}
      {selected && <DayBreakdown point={selected} close={() => select('')} />}
    </div>
  );
}
