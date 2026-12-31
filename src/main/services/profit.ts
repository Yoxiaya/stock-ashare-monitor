import { dailyProfit, type DailyProfit } from '@/shared/positions';
import { chinaClock } from '@/shared/domain';
import type { Mode, ViewState } from '@/shared/domain';
import { writeSetting, profitRows, deleteSetting } from '@/main/database/settings';
import { type Saved } from '@/main/database/profile';

export let profits: ViewState['profits'] = {};
export let profitError = false;
export function reportArchiveError() {
  profitError = true;
}
export function loadProfits(mode: Mode) {
  profits = {};
  profitError = false;
  for (const row of profitRows(mode)) {
    try {
      const entry: DailyProfit = JSON.parse(String(row.value));
      if (entry && Number.isFinite(entry.daily) && Array.isArray(entry.items)) profits[entry.day] = entry;
    } catch {
      profitError = true;
    }
  }
}

export function archiveProfit(
  saved: Saved,
  mode: Mode,
  quotes: ViewState['quotes'],
  sessionDate: string,
  tradingDay: boolean | null,
  changed: boolean,
) {
  if (!saved || (!saved.positions.length && !changed)) return;
  const now = Date.now();
  const day = chinaClock(now).date;
  const old = profits[day];
  const next =
    mode === 'live' && sessionDate === day && tradingDay === false
      ? null
      : dailyProfit(saved.positions, quotes, now, mode === 'live');
  const key = 'profit-' + mode + '-' + day;
  try {
    if (!next) {
      // 重启后报价尚未到齐时保留上次有效值，主动改仓则作废旧组合。
      if (changed && old) {
        deleteSetting(key);
        delete profits[day];
      }
      return;
    }
    if (!changed && old && ((old.closed && !next.closed) || old.at > next.at)) return;
    if (
      !changed &&
      old &&
      old.at === next.at &&
      old.closed === next.closed &&
      old.daily === next.daily &&
      old.pct === next.pct &&
      old.items.length === next.items.length &&
      next.items.every((item, i) => item.symbol === old.items[i].symbol && item.daily === old.items[i].daily)
    )
      return;
    for (const item of next.items)
      item.name ||= saved.stocks.find(s => s.symbol === item.symbol)?.name || item.symbol;
    writeSetting(key, next);
    profits[day] = next;
  } catch {
    profitError = true;
  }
}
