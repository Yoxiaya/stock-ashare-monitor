import type { ChartPrefs } from '@/shared/chart-prefs';
import { act } from '@/renderer/store/store';

export function patchPrefs(patch: Partial<ChartPrefs>) {
  void act({ type: 'chart-prefs', patch: { ...patch } });
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="chart-setting-row">
      <span>{label}</span>
      {children}
    </div>
  );
}
