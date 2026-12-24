import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { FeeRange } from '@/shared/positions';
import css from './fees.module.css';

const periods = { month: '月度', year: '今年', all: '全部', custom: '自定义' };
type Period = keyof typeof periods;

function monthAt(month: string, offset: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function useFeeRange(today: string) {
  const currentMonth = today.slice(0, 7);
  const [period, setPeriod] = useState<Period>('month');
  const [month, setMonth] = useState(currentMonth);
  const [custom, setCustom] = useState<FeeRange>({ start: currentMonth + '-01', end: today });
  const ranges = {
    month: {
      start: month + '-01',
      end: new Date(Date.parse(monthAt(month, 1) + '-01T00:00:00Z') - 1).toISOString().slice(0, 10),
    },
    year: { start: today.slice(0, 4) + '-01-01', end: today },
    all: { start: '', end: today },
    custom,
  };
  const range = ranges[period];
  const valid =
    period !== 'custom' || !!(range.start && range.end && range.start <= range.end && range.end <= today);
  return { today, period, setPeriod, month, setMonth, currentMonth, custom, setCustom, range, valid };
}

type FilterProps = { filter: ReturnType<typeof useFeeRange> };
function CustomDates({ filter }: FilterProps) {
  const { today, custom, setCustom } = filter;
  return (
    <div className={css.dates}>
      <label>
        开始
        <input
          type="date"
          max={today}
          value={custom.start}
          onChange={event => setCustom({ ...custom, start: event.target.value })}
        />
      </label>
      <label>
        结束
        <input
          type="date"
          max={today}
          value={custom.end}
          onChange={event => setCustom({ ...custom, end: event.target.value })}
        />
      </label>
    </div>
  );
}
export function FeeRangePicker({ filter }: FilterProps) {
  const { period, setPeriod, month, setMonth, currentMonth } = filter;
  return (
    <>
      <div className={css.tabs}>
        {(Object.keys(periods) as Period[]).map(key => (
          <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>
            {periods[key]}
          </button>
        ))}
      </div>
      {period === 'month' && (
        <div className={css.month}>
          <button aria-label="上个月" onClick={() => setMonth(monthAt(month, -1))}>
            <ChevronLeft size={15} />
          </button>
          <button title="回到本月" onClick={() => setMonth(currentMonth)}>
            {month.replace('-', ' 年 ')} 月
          </button>
          <button
            aria-label="下个月"
            disabled={month >= currentMonth}
            onClick={() => setMonth(monthAt(month, 1))}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      {period === 'custom' && <CustomDates filter={filter} />}
    </>
  );
}
