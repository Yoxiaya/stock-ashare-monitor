import { ChevronLeft, Eye, EyeOff, Maximize2 } from 'lucide-react';
import { act } from '@/renderer/store/store';
import type { ViewState } from '@/shared/domain';
import { changeAnalysis, expandAnalysis, periods, useAnalysis, type usePeriod } from './useAnalysis';
import css from './analysis.module.css';

export function CalendarTabs() {
  const visible = useAnalysis(state => state.visible);
  return (
    <div className={css.tabs} aria-label="盈亏视图">
      <button aria-pressed={!visible} onClick={() => changeAnalysis({ visible: false })}>
        盈亏日历
      </button>
      <button aria-pressed={visible} onClick={() => changeAnalysis({ visible: true })}>
        盈亏分析
      </button>
      {visible && (
        <button title="放大分析" aria-label="放大分析" onClick={() => void expandAnalysis()}>
          <Maximize2 size={13} />
        </button>
      )}
    </div>
  );
}
type Filter = ReturnType<typeof usePeriod>;
function Dates({ filter }: { filter: Filter }) {
  const { today, range } = filter;
  return (
    <div className={css.dates}>
      {(['start', 'end'] as const).map(field => (
        <input
          key={field}
          type="date"
          aria-label={field === 'start' ? '开始日期' : '结束日期'}
          max={today}
          value={range[field]}
          onChange={event => changeAnalysis({ custom: { ...range, [field]: event.target.value } })}
        />
      ))}
    </div>
  );
}
export function AnalysisHeader({
  filter,
  state,
}: {
  filter: Filter;
  state: Pick<ViewState, 'mode' | 'hidePositions' | 'layout'>;
}) {
  const { mode, hidePositions: hidden, layout } = state;
  return (
    <div className={css.head}>
      {layout === 'chart' && (
        <button onClick={() => void act({ type: 'exit-chart' })} title="返回 (Esc)">
          <ChevronLeft size={14} />
          返回
        </button>
      )}
      {layout === 'chart' && <strong>盈亏分析</strong>}
      <div className={css.switches}>
        {(Object.keys(periods) as (keyof typeof periods)[]).map(key => (
          <button
            key={key}
            aria-pressed={filter.period === key}
            onClick={() => changeAnalysis({ period: key })}
          >
            {periods[key]}
          </button>
        ))}
      </div>
      <button
        aria-label={hidden ? '显示盈亏' : '隐藏盈亏'}
        onClick={() => void act({ type: 'position-privacy', mode, hidden: !hidden })}
      >
        {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      {filter.period === 'custom' && <Dates filter={filter} />}
    </div>
  );
}
