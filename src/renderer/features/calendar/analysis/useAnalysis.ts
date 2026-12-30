import { create } from 'zustand';
import { notify, run } from '@/renderer/store/store';
import type { FeeRange } from '@/shared/positions';

export const periods = { month: '本月', year: '本年', all: '全部', custom: '自定义' };
type Period = keyof typeof periods;
interface AnalysisState {
  visible: boolean;
  expanded: boolean;
  period: Period;
  custom: FeeRange | null;
  daily: boolean;
}
export const useAnalysis = create<AnalysisState>(() => ({
  visible: false,
  expanded: false,
  period: 'month',
  custom: null,
  daily: false,
}));
export const changeAnalysis = useAnalysis.setState;
export async function expandAnalysis() {
  changeAnalysis({ expanded: true });
  const error = await run({ type: 'window-layout', layout: 'chart' });
  if (error) {
    changeAnalysis({ expanded: false });
    notify(error);
  }
}
export function usePeriod(today: string) {
  const { period, custom } = useAnalysis();
  const ranges = {
    month: { start: today.slice(0, 7) + '-01', end: today },
    year: { start: today.slice(0, 4) + '-01-01', end: today },
    all: { start: '', end: today },
  };
  const range = period === 'custom' ? (custom ?? ranges.month) : ranges[period];
  const valid =
    period !== 'custom' || !!(range.start && range.end && range.start <= range.end && range.end <= today);
  return { period, range, valid, today };
}
