import { useState } from 'react';
import { sessionLabels, type TrendPeriod, type TrendResult } from '@/shared/domain/group-trend';
import { percent } from '@/renderer/format';
import { TimeAxis } from './TimeAxis';
import css from './trend.module.css';

const COLORS = ['#8dc2ff', '#f2bf6b', '#c89cff', '#54d7c6'];
const WIDTH = 600,
  HEIGHT = 180,
  PADDING = 9;
const MIN_RANGE = 0.1;
function scale(result: TrendResult, intraday: boolean) {
  const values = result.lines.flatMap(line =>
    line.samples.map(sample => sample.value).filter(value => value != null),
  );
  const max = Math.max(0, ...values),
    min = Math.min(0, ...values);
  const top = max === min ? MIN_RANGE : max;
  const bottom = max === min ? -MIN_RANGE : min;
  const slots = (intraday ? sessionLabels : result.labels).length;
  const x = (index: number) => PADDING + (index * (WIDTH - 2 * PADDING)) / Math.max(1, slots - 1);
  const y = (value: number) => PADDING + ((top - value) * (HEIGHT - 2 * PADDING)) / (top - bottom);
  return { top, bottom, x, y, slots, empty: !values.length };
}
type Scale = ReturnType<typeof scale>;

function Paths({ result, axis, index }: { result: TrendResult; axis: Scale; index: number }) {
  const { x, y } = axis;
  return (
    <svg viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT} preserveAspectRatio="none" aria-hidden="true">
      {[axis.top, 0, axis.bottom].map((value, row) => (
        <line
          key={row}
          x1="0"
          x2={WIDTH}
          y1={y(value)}
          y2={y(value)}
          stroke={value === 0 ? '#758399' : 'var(--line)'}
          strokeDasharray={value === 0 ? '5 4' : undefined}
        />
      ))}
      <path d={'M' + x(index) + ' 0 V' + HEIGHT} stroke="#647487" strokeDasharray="3 4" />
      {result.lines.map((line, order) => {
        const points = line.samples
          .map(({ value }, slot) => (value == null ? '' : x(slot) + ',' + y(value)))
          .join(' ');
        const value = line.samples[index]?.value;
        return (
          <g key={line.id} stroke={COLORS[order]}>
            <polyline
              points={points}
              strokeWidth={order === 0 ? 1.9 : 1.4}
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {value != null && <circle cx={x(index)} cy={y(value)} r={4} fill={COLORS[order]} />}
          </g>
        );
      })}
    </svg>
  );
}

function Legend({ result, index }: { result: TrendResult; index: number }) {
  return (
    <div className={css.legend}>
      <span>{result.labels[index]}</span>
      {result.lines.map((line, order) => {
        const sample = line.samples[index];
        return (
          <span key={line.id} style={{ color: COLORS[order] }} title={line.name}>
            {result.lines.length > 1 && <em>{line.name}</em>}
            {percent(sample.value)}{' '}
            <small>
              {sample.count}/{line.symbols.length}
            </small>
          </span>
        );
      })}
    </div>
  );
}
function TrendTooltip({ result, index, position }: { result: TrendResult; index: number; position: number }) {
  const offset = 'min(' + Math.min(position, 1 - position) * 100 + '%, 100% - var(--tip-width) - 14px)';
  const side = position < 0.5 ? { left: offset } : { right: offset };
  return (
    <div className={css.tooltip} role="tooltip" style={side}>
      <time>
        {result.date} {result.labels[index]}
      </time>
      {result.lines.map((line, order) => {
        const sample = line.samples[index];
        return (
          <div key={line.id}>
            <span style={{ color: COLORS[order] }}>{line.name}</span>
            <b>{percent(sample.value)}</b>
            <small>
              {sample.count}/{line.symbols.length}
            </small>
          </div>
        );
      })}
    </div>
  );
}

export function TrendPlot({ result, period }: { result: TrendResult; period: TrendPeriod }) {
  const [cursor, select] = useState<number>();
  const axis = scale(result, period === '分时');
  const last = result.labels.length - 1;
  const index = Math.min(cursor ?? last, last);
  if (axis.empty) return <div className={css.empty}>暂无可绘制的行情</div>;
  return (
    <section aria-label="等权涨跌幅走势" className={css.plot}>
      <Legend result={result} index={last} />
      <div className={css.graph}>
        <div className={css.axis}>
          <span>{percent(axis.top)}</span>
          <span>{percent(axis.bottom)}</span>
        </div>
        <div className={css.canvas}>
          <TimeAxis
            labels={result.labels}
            period={period}
            position={slot => axis.x(slot) / WIDTH}
            cursor={cursor == null ? undefined : index}
          />
          <Paths result={result} axis={axis} index={index} />
          {cursor != null && <TrendTooltip result={result} index={index} position={axis.x(index) / WIDTH} />}
          <input
            type="range"
            aria-label="查看分组涨跌幅"
            min={0}
            max={axis.slots - 1}
            value={index}
            aria-valuetext={result.labels[index] + ' ' + percent(result.lines[0].samples[index].value)}
            onChange={event => select(Number(event.target.value))}
            onPointerLeave={() => select(undefined)}
            onFocus={() => select(index)}
            onBlur={() => select(undefined)}
            onPointerMove={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              const ratio =
                (((event.clientX - rect.left) * WIDTH) / rect.width - PADDING) / (WIDTH - 2 * PADDING);
              select(Math.max(0, Math.min(last, Math.round(ratio * (axis.slots - 1)))));
            }}
          />
        </div>
      </div>
    </section>
  );
}
