import { Minimize2, Settings2 } from 'lucide-react';
import { isMinutePeriod, periodLabel } from '@/shared/kline';
import type { Adjustment, ChartPeriod } from '@/shared/kline';
import { act, show } from '@/renderer/store/store';
import { MoreMenu } from './MoreMenu';
const ALL_PERIODS: ChartPeriod[] = ['intraday', '1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'];
const SMALL_PERIODS: ChartPeriod[] = ['intraday', '5m', '15m', '1d', '1w'];

function ExpandedActions({ refresh }: { refresh: () => void }) {
  return (
    <>
      <button className="period-tab" onClick={refresh}>
        刷新
      </button>
      <button className="period-tab" title="图表设置" onClick={() => show({ kind: 'chart-settings' })}>
        <Settings2 size={12} />
      </button>
      <button className="period-tab" title="退出大图 Esc" onClick={() => void act({ type: 'exit-chart' })}>
        <Minimize2 size={12} />
      </button>
    </>
  );
}
interface ToolbarProps {
  period: ChartPeriod;
  adjustment: Adjustment;
  big: boolean;
  refresh: () => void;
}

export function ChartToolbar({ period, adjustment, big, refresh }: ToolbarProps) {
  const periods = big ? ALL_PERIODS : SMALL_PERIODS;
  const morePeriods = ALL_PERIODS.filter(key => !periods.includes(key));
  return (
    <div className="chart-toolbar">
      {periods.map(key => (
        <button
          key={key}
          className={'period-tab' + (period === key ? ' active' : '')}
          onClick={() => void act({ type: 'chart-prefs', patch: { period: key } })}
        >
          {periodLabel[key]}
        </button>
      ))}
      {!big && (
        <MoreMenu
          period={period}
          options={morePeriods}
          onPick={key => void act({ type: 'chart-prefs', patch: { period: key } })}
          adjustment={period !== 'intraday' && !isMinutePeriod(period) ? adjustment : null}
          onAdjust={value => void act({ type: 'chart-prefs', patch: { adjustment: value } })}
          onRefresh={refresh}
          onSettings={() => show({ kind: 'chart-settings' })}
          onToggleBig={() => void act({ type: 'window-layout', layout: 'chart' })}
        />
      )}
      {big && period !== 'intraday' && !isMinutePeriod(period) && (
        <div className="seg">
          {(['none', 'forward', 'backward'] as const).map(value => (
            <button
              key={value}
              className={'period-tab' + (adjustment === value ? ' active' : '')}
              onClick={() => void act({ type: 'chart-prefs', patch: { adjustment: value } })}
            >
              {value === 'none' ? '不复权' : value === 'forward' ? '前复权' : '后复权'}
            </button>
          ))}
        </div>
      )}
      <span className="flex-spacer" />
      {big && <ExpandedActions refresh={refresh} />}
    </div>
  );
}
