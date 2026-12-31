import { useState } from 'react';
import { assetHistory, type AssetPoint } from '@/shared/domain/portfolio/asset-history';
import type { FundsAccount, FundsSummary } from '@/shared/domain/portfolio/funds';
import type { PositionBook } from '@/shared/domain/portfolio/types';
import { chinaClock } from '@/shared/domain/market';
import { amount, percent, signedAmount } from '@/renderer/format';
import css from './funds.module.css';

const metrics = { total: '总资产', profit: '累计盈亏', returnPct: '收益率' };
type Metric = keyof typeof metrics;
const periods = ['近一月', '近三月', '今年', '全部'];
function fromDay(period: string) {
  const today = chinaClock(Date.now()).date;
  if (period === '全部') return '';
  if (period === '今年') return today.slice(0, 4) + '-01-01';
  const date = new Date(today);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() - (period === '近一月' ? 1 : 3), 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
  date.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return date.toISOString().slice(0, 10);
}
function plot(points: AssetPoint[], metric: Metric) {
  const keys: Array<Metric | 'net'> = metric === 'total' ? ['total', 'net'] : [metric];
  const values = points.flatMap(point => keys.map(key => point[key] ?? 0));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = (index: number) => 4 + (292 * index) / Math.max(1, points.length - 1);
  const y = (value: number) => (high === low ? 60 : 110 - (100 * (value - low)) / (high - low));
  return (
    <svg viewBox="0 0 300 120" role="img" aria-label={metrics[metric] + '走势'}>
      {[10, 60, 110].map(level => (
        <path key={level} d={'M4 ' + level + ' h292'} stroke="var(--line)" />
      ))}
      {keys.map(key => {
        const color = key === 'net' ? '#efbd73' : '#86bcff';
        const path = points
          .map((point, index) => {
            const value = point[key];
            if (value === null) return '';
            return (points[index - 1]?.[key] == null ? 'M' : 'L') + x(index) + ' ' + y(value);
          })
          .join(' ');
        const last = points.at(-1)?.[key];
        return (
          <g key={key}>
            <path
              d={path}
              stroke={color}
              fill="none"
              strokeWidth="2"
              strokeDasharray={key === 'net' ? '4 3' : undefined}
            />
            {last != null && <circle cx={x(points.length - 1)} cy={y(last)} r="3" fill={color} />}
          </g>
        );
      })}
    </svg>
  );
}
interface Props {
  account: FundsAccount;
  books: PositionBook[];
  report: FundsSummary;
}
export function AssetChart({ account, books, report }: Props) {
  const [period, select] = useState('全部');
  const [metric, choose] = useState<Metric>('total');

  const history = assetHistory(account, books, report, Date.now());
  const start = fromDay(period);
  const points = history.filter(point => point.day >= start);

  return (
    <div className={css.panel}>
      <div className={css.buttons}>
        {periods.map(label => (
          <button key={label} aria-pressed={period === label} onClick={() => select(label)}>
            {label}
          </button>
        ))}
      </div>
      <div className={css.buttons}>
        {(Object.keys(metrics) as Metric[]).map(key => (
          <button key={key} aria-pressed={metric === key} onClick={() => choose(key)}>
            {metrics[key]}
          </button>
        ))}
      </div>
      <PlotDetails points={points} metric={metric} />
      <small>
        按记录日展示，缺失日期不补零。收益率自启用起按资金进出时间加权复利估算，区间按所选记录复合计算。
        {report.total === null && '当前报价不全。'}
      </small>
    </div>
  );
}
function PlotDetails({ points, metric }: { points: AssetPoint[]; metric: Metric }) {
  const [index, select] = useState<number>();
  const latest = points[index ?? -1] ?? points.at(-1);
  const compounded = points.reduce<number | null>(
    (growth, point) =>
      growth === null || point.dailyPct === null ? null : growth * (1 + point.dailyPct / 100),
    1,
  );
  return (
    <>
      {latest ? (
        <>
          <div className={css.line}>
            <b>
              {metrics[metric]} {metric === 'returnPct' ? percent(latest.returnPct) : amount(latest[metric])}
            </b>
            {metric === 'total' && <span style={{ color: '#efbd73' }}>┄ 净投入 {amount(latest.net)}</span>}
          </div>
          <div
            onMouseMove={event => {
              const bounds = event.currentTarget.getBoundingClientRect();
              select(Math.round(((points.length - 1) * (event.clientX - bounds.left)) / bounds.width));
            }}
            onMouseLeave={() => select(undefined)}
          >
            {plot(points, metric)}
          </div>
          <div className={css.line}>
            <small>{points[0].day}</small>
            <b>{latest.day.slice(5)}</b>
            <small>{points.at(-1)?.day}</small>
          </div>
          <div className={css.line}>
            <span>累计 {signedAmount(latest.profit)}</span>
            <span>区间 {percent(compounded === null ? null : (compounded - 1) * 100)}</span>
          </div>
        </>
      ) : (
        <small>暂无有效快照</small>
      )}
    </>
  );
}
