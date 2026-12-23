import { useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { chinaClock, type ViewState } from '../../../shared/domain';
import { act } from '../../store/store';
import { clock, percent, signedAmount, trend } from '../../format';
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

export function ProfitCalendar({ state }: { state: ViewState }) {
  const today = chinaClock(Date.now()).date;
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
      .sort()
      .at(-1);
    select(next === today.slice(0, 7) ? '' : (latest ?? next + '-01'));
  };
  return (
    <section id="profit-calendar" className={css.panel} aria-label="盈亏日历">
      <div className={css.head}>
        <button aria-label="上个月" onClick={() => changeMonth(-1)}>
          <ChevronLeft size={15} />
        </button>
        <b>
          {year} 年 {m} 月
        </b>
        <button aria-label="下个月" disabled={month >= today.slice(0, 7)} onClick={() => changeMonth(1)}>
          <ChevronRight size={15} />
        </button>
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
      <div className={css.grid}>
        {Array.from('一二三四五六日', label => (
          <span key={label}>{label}</span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = month + '-' + pad(i + 1);
          const item = state.profits[day];
          const value = hidden ? null : item?.daily;
          return (
            <button
              key={day}
              data-day={day}
              disabled={day > today}
              style={!i ? { gridColumnStart: offset + 1 } : undefined}
              aria-pressed={day === selected}
              aria-current={day === today ? 'date' : undefined}
              className={value == null ? '' : trend(value)}
              title={value == null ? day : day + '  ' + signedAmount(value) + ' 元'}
              onClick={() => select(day === today ? '' : day)}
            >
              <span>{i + 1}</span>
              <b>{value != null ? shortAmount(value) : item ? '••' : ''}</b>
            </button>
          );
        })}
      </div>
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
      {current &&
        !hidden &&
        current.items.map(item => (
          <div className={css.item} key={item.symbol}>
            <span title={item.symbol}>{item.name}</span>
            <b className={trend(item.daily)}>{signedAmount(item.daily)}</b>
          </div>
        ))}
      {!entries.length && <p>有持仓和有效报价后自动记录</p>}
    </section>
  );
}
