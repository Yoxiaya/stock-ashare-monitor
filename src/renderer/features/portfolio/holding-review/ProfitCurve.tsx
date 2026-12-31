import { useState } from 'react';
import type { ProfitSample } from '@/shared/positions';
import { signedAmount, trend } from '@/renderer/format';
import css from './review.module.css';

const WIDTH = 600;
const HEIGHT = 110;
const INSET = 7;

function coordinates(points: ProfitSample[]) {
  const high = points.reduce((max, point) => Math.max(max, point.net), 0);
  const low = points.reduce((min, point) => Math.min(min, point.net), 0);
  const horizontal = (index: number) => INSET + (index * (WIDTH - 2 * INSET)) / (points.length - 1);
  const vertical = (net: number) =>
    high === low ? HEIGHT / 2 : INSET + ((high - net) * (HEIGHT - 2 * INSET)) / (high - low);
  return {
    horizontal,
    vertical,
    path: points.map((point, index) => horizontal(index) + ',' + vertical(point.net)).join(' '),
  };
}

export function ProfitCurve({ points }: { points: ProfitSample[] }) {
  const [hover, setHover] = useState<number>();
  if (points.length < 2) return <small>至少需要两个日期的盈亏数据才能绘制曲线</small>;
  const last = points.length - 1;
  const index = Math.min(hover ?? last, last);
  const point = points[index];
  const { horizontal, vertical, path } = coordinates(points);
  const zero = vertical(0);
  return (
    <section className={css.curve} aria-label="本轮盈亏曲线">
      <div className={css.line}>
        累计盈亏（元）
        <span>
          {point.day}　<b className={trend(point.net)}>{signedAmount(point.net)}</b>
        </span>
      </div>
      <svg viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT} preserveAspectRatio="none" aria-hidden="true">
        <path d={'M0 ' + zero + ' H' + WIDTH} stroke="var(--muted)" strokeDasharray="4 5" />
        <polyline
          points={path}
          fill="none"
          stroke="var(--blue)"
          strokeWidth="1.6"
          vectorEffect="non-scaling-stroke"
        />
        <path d={'M' + horizontal(index) + ' 0 V' + HEIGHT} stroke="var(--blue)" opacity=".5" />
        <ellipse cx={horizontal(index)} cy={vertical(point.net)} rx="5" ry="3" fill="var(--blue)" />
      </svg>
      <input
        type="range"
        aria-label="查看每日盈亏"
        aria-valuetext={point.day + ' ' + signedAmount(point.net)}
        min={0}
        max={last}
        value={index}
        onChange={event => setHover(Number(event.target.value))}
        onPointerMove={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const fraction = (((event.clientX - rect.left) * WIDTH) / rect.width - INSET) / (WIDTH - 2 * INSET);
          setHover(Math.max(0, Math.round(fraction * last)));
        }}
        onPointerLeave={() => setHover(undefined)}
      />
      <div className={css.line}>
        <small>{points[0].day}</small>
        <small>{points[last].day}</small>
      </div>
    </section>
  );
}
