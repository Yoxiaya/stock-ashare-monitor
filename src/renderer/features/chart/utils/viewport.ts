import type { LogicalRange } from 'lightweight-charts';
import { chinaClock } from '@/shared/domain';
import { notify } from '@/renderer/store/store';
import { z } from 'zod';

const viewportSchema = z
  .object({
    from: z.number(),
    to: z.number(),
    anchor: z.number().nullable(),
    day: z.string(),
  })
  .refine(value => value.from < value.to);
export type Viewport = z.infer<typeof viewportSchema>;
export const LATEST_BAR_TOLERANCE = 0.5;
export function readViewport(key: string | null) {
  if (!key) return null;
  try {
    const parsed = viewportSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    console.warn('图表视图读取失败，使用默认范围。');
    return null;
  }
}
export function saveViewport(key: string, view: Viewport | null) {
  try {
    if (view) localStorage.setItem(key, JSON.stringify(view));
    else localStorage.removeItem(key);
  } catch {
    notify('无法保存图表缩放位置。');
  }
}
export function viewportDay(times: number[], intraday: boolean) {
  return intraday && times.length ? chinaClock(times[0]).date : '';
}
export function captureViewport(range: LogicalRange, times: number[], day: string): Viewport | null {
  const last = times.length - 1;
  if (day && range.from <= LATEST_BAR_TOLERANCE && range.to >= last - LATEST_BAR_TOLERANCE) return null;
  // 跟随最新时记相对距离，回看历史时锚定具体时间。
  const anchor = range.to < last - LATEST_BAR_TOLERANCE ? times[Math.max(0, Math.round(range.to))] : null;
  return { from: range.from - last, to: range.to - last, anchor, day };
}
export function resolveViewport(saved: Viewport | null, times: number[], day: string) {
  if (!saved || saved.day !== day) return null;
  const last = times.length - 1;
  const index = saved.anchor === null ? last : times.indexOf(saved.anchor);
  if (index < 0) return null;
  const offset = index - Math.round(saved.to);
  const origin = saved.anchor === null ? last : offset;
  return { from: origin + saved.from, to: origin + saved.to };
}
