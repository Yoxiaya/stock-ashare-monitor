import { chinaClock, staleAfter, type ViewState } from '@/shared/domain';
import {
  assetHistory,
  dailyAccountRate,
  fundsSummary,
  positionValue,
  summarizePositions,
  type PositionBook,
  type PositionPrefs,
  type PositionValue,
  type Trade,
  type TradeKind,
} from '@/shared/positions';

export const kinds = { opening: '已有持仓', buy: '买入', sell: '卖出' };
export type Editor = {
  book?: PositionBook;
  trade?: Trade;
  kind: TradeKind;
  timeMode?: 'match' | 'manual';
  preview?: 'calculator';
};
export type Field = NonNullable<PositionPrefs['sort']>['key'];
export type Row = PositionValue & { book: PositionBook; name: string; warning: string };
export function selectPortfolio(state: ViewState, now: number) {
  const { sort } = state.positionPrefs;
  const day = chinaClock(now).date;
  const all: Row[] = state.positions.map(book => {
    const q = state.quotes[book.symbol];
    const name =
      state.stocks.find(stock => stock.symbol === book.symbol)?.name || book.name || book.symbol.slice(3);
    const warning = !q
      ? '暂无报价'
      : q.suspended
        ? '停牌'
        : state.mode === 'live' && state.connection.phase !== 'connected'
          ? '已断开'
          : state.activeSession && now - q.at > staleAfter
            ? '报价未更新'
            : '';
    return { book, name, warning, ...positionValue(book, q, day) };
  });
  const summary = summarizePositions(all);
  const rows = all.filter(row => row.quantity > 0);
  if (sort)
    rows.sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      const diff =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-CN');
      return sort.desc ? -diff : diff;
    });
  const funds =
    state.funds && !state.hidePositions
      ? fundsSummary(state.funds, state.positions, summary.value)
      : undefined;
  const returnPct =
    state.funds && funds && funds.total !== null && state.layout === 'expanded'
      ? (assetHistory(state.funds, state.positions, funds, now).at(-1)?.returnPct ?? null)
      : null;
  const dailyPct =
    state.funds && funds ? dailyAccountRate(state.funds, funds, all, day, summary.daily) : summary.dailyPct;
  return { all, rows, summary: { ...summary, dailyPct }, day, funds, returnPct };
}

export type Portfolio = ReturnType<typeof selectPortfolio>;
