import type { SubKind } from '@/renderer/features/chart/types';
import type { ChartPrefs, SubIndicatorType } from '@/shared/chart-prefs';
import { act } from '@/renderer/store/store';
import { SUB_LABEL } from '@/renderer/features/chart/utils/indicator-labels';
const subOf = (prefs: ChartPrefs): SubKind[] => prefs.subs.map(sub => sub.type);

export function IndicatorBar({
  prefs,
  maxSubs,
  showLatest,
  onLatest,
}: {
  prefs: ChartPrefs;
  maxSubs: number;
  showLatest: boolean;
  onLatest: () => void;
}) {
  const subKinds = subOf(prefs).slice(0, maxSubs);
  return (
    <div className="chart-subbar">
      {(['vol', 'macd', 'kdj', 'rsi', 'obv'] as SubKind[]).map(kind => {
        const active = subKinds.includes(kind);
        // 点击即切换：已显示则关闭；未显示且副图满员时替换最后一个。
        const next: SubIndicatorType[] = active
          ? subKinds.filter(item => item !== kind)
          : subKinds.length >= maxSubs
            ? [...subKinds.slice(0, maxSubs - 1), kind]
            : [...subKinds, kind];
        return (
          <button
            key={kind}
            className={'period-tab' + (active ? ' active' : '')}
            title={active ? '关闭 ' + SUB_LABEL[kind] : '切换到 ' + SUB_LABEL[kind]}
            onClick={() => void act({ type: 'chart-prefs', patch: { subs: next.map(type => ({ type })) } })}
          >
            {SUB_LABEL[kind]}
          </button>
        );
      })}
      <span className="flex-spacer" />
      <button className="period-tab" hidden={!showLatest} onClick={onLatest}>
        回到最新 →
      </button>
    </div>
  );
}
