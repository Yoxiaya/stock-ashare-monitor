import { type PositionBook, type PositionPrefs } from '@/shared/positions';
import type { Alert, Group, Rule, SortSettings, Stock } from '@/shared/domain';

export const sample = [
  { symbol: 'SH.600519', name: '贵州茅台', price: 1468.52, close: 1451.3 },
  { symbol: 'SZ.300750', name: '宁德时代', price: 268.42, close: 263.61 },
  { symbol: 'SH.601318', name: '中国平安', price: 54.68, close: 55.02 },
  { symbol: 'SZ.000333', name: '美的集团', price: 72.18, close: 71.56 },
  { symbol: 'SZ.002594', name: '比亚迪', price: 102.36, close: 103.42 },
  { symbol: 'SH.600036', name: '招商银行', price: 42.82, close: 42.54 },
];
export interface Saved {
  funds?: import('@/shared/domain/portfolio/funds').FundsAccount;
  positions: PositionBook[];
  positionPrefs: PositionPrefs;
  hidePositions: boolean;
  stocks: Stock[];
  rules: Rule[];
  alerts: Alert[];
  groups: Group[];
  sorts: SortSettings;
}
const defaultSorts: SortSettings = { watch: 'custom', groups: 'custom', members: 'custom' };
export const empty: Saved = {
  positions: [],
  positionPrefs: { daily: false, sort: null },
  hidePositions: false,
  stocks: [],
  rules: [],
  alerts: [],
  groups: [],
  sorts: defaultSorts,
};
export const defaultDemo: Saved = {
  ...empty,
  stocks: [
    ...sample.map(({ symbol, name }) => ({ symbol, name, pinned: true })),
    { symbol: 'SZ.300014', name: '亿纬锂能', pinned: false },
  ],
  rules: [],
  groups: [
    { id: 'demo-group-liquor', name: '白酒', symbols: ['SH.600519'], collapsed: true },
    {
      id: 'demo-group-energy',
      name: '新能源',
      symbols: ['SZ.300750', 'SZ.300014', 'SZ.002594'],
      collapsed: false,
    },
    { id: 'demo-group-bank', name: '银行', symbols: ['SH.600036'], collapsed: true },
  ],
};

// 旧版存储没有分组、排序与 pinned 字段：补默认值且不清空数据，已有自选全部视为已关注。
export function migrate(raw: Saved): Saved {
  return {
    stocks: (raw.stocks ?? []).map(({ symbol, name, pinned }) => ({
      symbol,
      name,
      pinned: pinned !== false,
    })),
    ...(raw.funds ? { funds: raw.funds } : {}),
    positions: raw.positions ?? [],
    positionPrefs: raw.positionPrefs ?? empty.positionPrefs,
    hidePositions: raw.hidePositions === true,
    rules: raw.rules ?? [],
    alerts: raw.alerts ?? [],
    groups: raw.groups ?? [],
    sorts: { ...defaultSorts, ...(raw.sorts ?? {}) },
  };
}
