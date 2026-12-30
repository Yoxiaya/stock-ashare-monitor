import { CalendarTabs } from './analysis/AnalysisHeader';
import { ProfitAnalysis } from './analysis/ProfitAnalysis';
import { useAnalysis } from './analysis/useAnalysis';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { chinaClock, type ViewState } from '@/shared/domain';
import { act } from '@/renderer/store/store';
import { feeTotals, feeTrades } from '@/shared/positions';
import { amount, clock, percent, signedAmount, trend } from '@/renderer/format';
import css from './profit-calendar.module.css';

const pad = (n: number) => String(n).padStart(2, '0');

function shortAmount(n: number) {
  const value = Math.abs(n);
  if (!value) return '0';
  const digits =
    value >= 10000
      ? (value / 10000).toFixed(value >= 100000 ? 0 : 1) + '万'
      : value < 1
        ? value.toFixed(2).replace(/^0/, '')
        : value.toFixed(0);
  return (n > 0 ? '+' : '−') + digits;
}

// 七列小窗优先保留小幅波动的精度，完整百分比可在悬停和明细中查看。
function shortReturn(value: number) {
  if (!value) return '0%';
  const absolute = Math.abs(value);
  const digits = absolute >= 100 ? 0 : absolute >= 10 ? 1 : 2;
  const label = Number(absolute.toFixed(digits));
  if (!label) return '≈0%';
  return (value < 0 ? '−' : '') + label + '%';
}

function useCalendar(state: ViewState) {
  const today = chinaClock(Date.now()).date;
  const [showReturn, setShowReturn] = useState(false);
  const [selection, select] = useState('');
  const selected = selection || today;
  const month = selected.slice(0, 7);
  const [year, m] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const hidden = state.hidePositions;
  const entries = Object.values(state.profits).filter(row => row.day.startsWith(month));
  const sum = entries.reduce((total, row) => total + Math.round(row.daily * 1000), 0) / 1000;
  const current = state.profits[selected];
  const changeMonth = (delta: number) => {
    const next = new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
    const latest = Object.keys(state.profits)
      .filter(day => day.startsWith(next))
      .toSorted()
      .at(-1);
    select(next === today.slice(0, 7) ? '' : (latest ?? next + '-01'));
  };
  return {
    showReturn,
    setShowReturn,
    today,
    select,
    selected,
    month,
    year,
    m,
    offset,
    days,
    hidden,
    entries,
    sum,
    current,
    changeMonth,
  };
}
interface CalendarProps {
  state: ViewState;
  calendar: ReturnType<typeof useCalendar>;
}
function CalendarMetric({ calendar }: { calendar: CalendarProps['calendar'] }) {
  const { showReturn, setShowReturn } = calendar;
  return (
    <div className={css.metric} role="group" aria-label="日历显示">
      <button aria-pressed={!showReturn} onClick={() => setShowReturn(false)}>
        金额
      </button>
      <button aria-pressed={showReturn} onClick={() => setShowReturn(true)}>
        收益率
      </button>
    </div>
  );
}

function CalendarHead({ state, calendar }: CalendarProps) {
  const { year, m, changeMonth, select, month, today, hidden, entries, sum } = calendar;
  return (
    <>
      <div className={css.head}>
        <button aria-label="上个月" onClick={() => changeMonth(-1)}>
          <ChevronLeft size={15} />
        </button>
        <b>
          {year}年{m}月
        </b>
        <button aria-label="下个月" disabled={month >= today.slice(0, 7)} onClick={() => changeMonth(1)}>
          <ChevronRight size={15} />
        </button>
        <CalendarMetric calendar={calendar} />
        <button className={css.today} onClick={() => select('')}>
          今天
        </button>
        <button
          title={hidden ? '显示盈亏' : '隐藏盈亏'}
          onClick={() => void act({ type: 'position-privacy', mode: state.mode, hidden: !hidden })}
        >
          {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
      <div className={css.total}>
        <span>月盈亏（元）</span>
        <strong className={hidden ? '' : trend(sum)}>
          {hidden ? '••••' : entries.length ? signedAmount(sum) : '—'}
        </strong>
        <span>已记 {entries.length} 天</span>
      </div>
    </>
  );
}
function CalendarGrid({ state, calendar }: CalendarProps) {
  const { days, month, offset, selected, today, select, hidden, showReturn } = calendar;
  return (
    <div className={css.grid}>
      {Array.from('一二三四五六日', label => (
        <span key={label}>{label}</span>
      ))}
      {Array.from({ length: days }, (_, i) => {
        const day = month + '-' + pad(i + 1);
        const item = state.profits[day];
        const value = hidden ? null : showReturn ? item?.pct : item?.daily;
        const label = value == null ? '' : showReturn ? percent(value) : signedAmount(value) + ' 元';
        const display =
          value == null ? (hidden ? '••' : '—') : showReturn ? shortReturn(value) : shortAmount(value);
        return (
          <button
            key={day}
            data-day={day}
            disabled={day > today}
            style={!i ? { gridColumnStart: offset + 1 } : undefined}
            aria-pressed={day === selected}
            aria-current={day === today ? 'date' : undefined}
            className={value == null ? '' : trend(value)}
            title={label ? day + '  ' + label : day}
            onClick={() => select(day === today ? '' : day)}
          >
            <span>{i + 1}</span>
            <b className={showReturn ? css.rate : undefined}>{item ? display : ''}</b>
          </button>
        );
      })}
    </div>
  );
}
export function ProfitCalendar({ state }: { state: ViewState }) {
  const calendar = useCalendar(state);
  const visible = useAnalysis(store => store.visible);
  return (
    <section id="profit-calendar" className={css.panel} aria-label={visible ? '盈亏分析' : '盈亏日历'}>
      <CalendarTabs />
      {visible ? <ProfitAnalysis state={state} /> : <CalendarBody state={state} calendar={calendar} />}
    </section>
  );
}
function CalendarBody({ calendar, state }: CalendarProps) {
  const { selected, hidden, current, entries } = calendar;
  return (
    <>
      <CalendarHead calendar={calendar} state={state} />
      <CalendarGrid calendar={calendar} state={state} />
      {state.profitError && <p role="alert">部分盈亏记录读写失败</p>}
      <div className={css.detail}>
        <b>{selected.slice(5).replace('-', '/')}</b>
        {current && !hidden && (
          <>
            <strong className={trend(current.daily)}>{signedAmount(current.daily)}</strong>
            <span className={trend(current.daily)}>{percent(current.pct)}</span>
          </>
        )}
        <small>
          {!current
            ? '暂无完整记录'
            : hidden
              ? '已隐藏'
              : current.closed
                ? '收盘'
                : (state.mode === 'demo' ? '模拟 ' : '估算 ') + clock.format(current.at).slice(0, 5)}
        </small>
      </div>
      {!hidden && <DayFees state={state} day={selected} />}
      {current &&
        !hidden &&
        current.items.map(item => (
          <div className={css.item} key={item.symbol}>
            <span title={item.symbol}>{item.name}</span>
            <b className={trend(item.daily)}>{signedAmount(item.daily)}</b>
          </div>
        ))}
      {!entries.length && <p>有持仓和有效报价后自动记录</p>}
    </>
  );
}

function DayFees({ state, day }: { state: ViewState; day: string }) {
  const trades = state.positions.flatMap(book => feeTrades(book, { start: day, end: day }));
  if (!trades.length) return null;
  const totals = feeTotals(trades);
  const record = state.profits[day];
  const canRestoreGross =
    record &&
    trades.every(trade => trade.at <= record.at) &&
    state.positions.every(
      book =>
        !book.trades.some(t => t.day === day && t.kind !== 'opening') ||
        record.items.some(item => item.symbol === book.symbol),
    );
  return (
    <div className={css.fees}>
      {canRestoreGross && (
        <div className={css.item}>
          <span>费前盈亏</span>
          <b>{signedAmount(record.daily + totals.total)}</b>
        </div>
      )}
      <div className={css.item}>
        <span>交易费用 · {totals.count} 笔</span>
        <b>{amount(totals.total)}</b>
      </div>
      <small>
        {record && '当日盈亏已扣费。'}
        {totals.estimatedCount > 0 && '含预估 ' + amount(totals.estimated) + ' 元。'}
        {totals.pending > 0 && totals.pending + ' 笔待补。'}
      </small>
    </div>
  );
}
