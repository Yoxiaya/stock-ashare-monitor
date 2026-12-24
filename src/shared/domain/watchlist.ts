import { quoteValue, quoteChangeAmount, type Quote } from './market';
export type SortPage = 'watch' | 'groups' | 'members';
export type SortMode = 'custom' | 'change-asc' | 'change-desc';
export type WatchColumn = 'name' | 'price' | 'delta' | 'change';
export type WatchSort = 'custom' | `${WatchColumn}-${'asc' | 'desc'}`;
export interface SortSettings {
  watch: WatchSort;
  groups: SortMode;
  members: SortMode;
}

export function validSort(page: SortPage, mode: unknown): mode is WatchSort {
  if (page !== 'watch' && page !== 'groups' && page !== 'members') return false;
  if (mode === 'custom' || mode === 'change-asc' || mode === 'change-desc') return true;
  return page === 'watch' && typeof mode === 'string' && /^(name|price|delta)-(asc|desc)$/.test(mode);
}

export function nextWatchSort(mode: WatchSort, column: WatchColumn): WatchSort {
  const first: WatchSort = column === 'name' ? 'name-asc' : `${column}-desc`;
  const second: WatchSort = column === 'name' ? 'name-desc' : `${column}-asc`;
  return mode === first ? second : mode === second ? 'custom' : first;
}

const compareNames = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true }).compare;
export function sortWatch(stocks: Stock[], quotes: Record<string, Quote>, mode: WatchSort) {
  if (mode === 'custom') return stocks;
  const direction = mode.endsWith('-asc') ? 1 : -1;
  const value = (stock: Stock) => {
    const q = quotes[stock.symbol];
    if (!q) return null;
    if (mode.startsWith('price-')) return q.price;
    return mode.startsWith('delta-') ? quoteChangeAmount(q) : quoteValue(q, 'change');
  };
  return [...stocks].sort((a, b) => {
    if (mode.startsWith('name-'))
      return direction * compareNames(a.name || a.symbol.slice(3), b.name || b.symbol.slice(3));
    const left = value(a);
    const right = value(b);
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return direction * (left - right);
  });
}

export interface Stock {
  symbol: string;
  name: string;
  // 是否加入首页自选。false 表示股票只存在于分组中（或已取消关注但仍有分组/提醒）。
  pinned: boolean;
}

export interface Group {
  id: string;
  name: string;
  // 成员代码按用户自定义顺序排列；一只股票可同时属于多个分组。
  symbols: string[];
  // 记住上次展开状态，默认折叠。
  collapsed: boolean;
}
// 分组等权平均涨跌幅：仅统计有有效涨跌幅的成员，全部缺失时返回 null。
export function equalWeightChange(symbols: string[], quotes: Record<string, Quote>): number | null {
  let sum = 0;
  let count = 0;
  for (const symbol of symbols) {
    const quote = quotes[symbol];
    if (!quote) continue;
    const value = quoteValue(quote, 'change');
    if (value === null) continue;
    sum += value;
    count++;
  }
  return count === 0 ? null : sum / count;
}

// 先验证目标位置，再更新两组，避免无效拖放导致源组丢失成员。
export function moveMember(source: Group | null, target: Group, symbol: string, before: string | null) {
  if (source && !source.symbols.includes(symbol)) throw new Error('这只股票不在此分组中。');
  const ordered = target.symbols.filter(item => item !== symbol);
  const index = before === null ? ordered.length : ordered.indexOf(before);
  if (index < 0) throw new Error('插入位置无效，请重试。');
  ordered.splice(index, 0, symbol);
  if (source && source !== target) source.symbols = source.symbols.filter(item => item !== symbol);
  target.symbols = ordered;
}
