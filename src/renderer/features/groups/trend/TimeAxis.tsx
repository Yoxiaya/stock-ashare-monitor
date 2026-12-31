import { useLayoutEffect, useRef, useState } from 'react';
import { sessionLabels, type TrendPeriod } from '@/shared/domain/group-trend';
import css from './trend.module.css';

const HOURS = ['09:30', '10:30', '11:30', '14:00', '15:00'];
const SHOW_RESUME_WIDTH = 320;
const LABEL_WIDTH = 32;
const LABEL_GAP = 6;
const WIDE_AXIS = 400;
const DATE_SPACING = 54;
const WIDE_DATE_SPACING = 78;
const MONTH_SPACING = 48;
const MAX_DATE_TICKS = 7;
const MAX_COMPACT_TICKS = 5;

interface Props {
  labels: string[];
  period: TrendPeriod;
  position: (index: number) => number;
  cursor?: number;
}

function timeTicks(period: TrendPeriod, labels: string[], width: number) {
  if (period === '分时')
    return HOURS.map(time => ({
      index: sessionLabels.indexOf(time),
      text: time === '11:30' && width >= SHOW_RESUME_WIDTH ? '11:30/13:00' : time,
    }));
  if (period === '1年') {
    return labels.flatMap((date, index) => {
      if (index && labels[index - 1].slice(0, 7) === date.slice(0, 7)) return [];
      return [{ index, text: date.slice(5, 7) + '月' }];
    });
  }
  return labels.map((date, index) => ({ index, text: date.slice(5) }));
}

function tickDensity(period: TrendPeriod, width: number) {
  const wide = width >= WIDE_AXIS;
  if (period === '分时') return { spacing: LABEL_WIDTH, limit: HOURS.length };
  if (period === '1年') return { spacing: MONTH_SPACING, limit: wide ? Infinity : MAX_COMPACT_TICKS };
  return {
    spacing: wide ? WIDE_DATE_SPACING : DATE_SPACING,
    limit: wide ? MAX_DATE_TICKS : MAX_COMPACT_TICKS,
  };
}

// 保持刻度落在真实交易日，窄窗只降低标注密度。
function fitTicks(
  ticks: ReturnType<typeof timeTicks>,
  center: (index: number) => number,
  width: number,
  period: TrendPeriod,
) {
  if (ticks.length <= 2) return ticks;
  const { spacing, limit } = tickDensity(period, width);
  const capacity = Math.min(limit, 1 + Math.floor((width - LABEL_WIDTH) / spacing));
  for (let count = Math.min(capacity, ticks.length); count > 2; count--) {
    const selected = Array.from(
      { length: count },
      (_, slot) => ticks[Math.round((slot * (ticks.length - 1)) / (count - 1))],
    );
    if (
      selected.every(
        (tick, index) => !index || center(tick.index) - center(selected[index - 1].index) >= spacing,
      )
    )
      return selected;
  }
  return [ticks[0], ticks[ticks.length - 1]];
}

export function TimeAxis({ labels, period, position, cursor }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const ticks = timeTicks(period, labels, width);
  const center = (index: number) =>
    Math.max(LABEL_WIDTH / 2, Math.min(width - LABEL_WIDTH / 2, position(index) * width));
  const active = cursor == null ? null : center(cursor);
  const visible = fitTicks(ticks, center, width, period);
  return (
    <div className={css.timeAxis} aria-label="时间轴" ref={root}>
      {visible.map(({ index, text }) => {
        const gap = text.includes('/') ? LABEL_WIDTH * 1.5 : LABEL_WIDTH;
        const hidden = active != null && Math.abs(center(index) - active) < gap + LABEL_GAP;
        return (
          <div key={index}>
            <i style={{ left: position(index) * width }} />
            <span style={{ left: center(index), visibility: hidden ? 'hidden' : 'visible' }}>{text}</span>
          </div>
        );
      })}
      {cursor != null && active != null && (
        <strong style={{ left: active }}>
          {period === '分时' ? labels[cursor] : labels[cursor].slice(5)}
        </strong>
      )}
    </div>
  );
}
