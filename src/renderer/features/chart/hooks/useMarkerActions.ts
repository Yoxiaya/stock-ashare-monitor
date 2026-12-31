import { useState } from 'react';
import type { ViewState } from '@/shared/domain';
import { markerTime, type Trade } from '@/shared/positions';
import type { ChartPeriod } from '@/shared/kline';
import type { ChartInstance } from './useChartInstance';
import { usePortfolioActions } from '../../portfolio/usePortfolioActions';

interface Selection {
  key: string;
  ids: string[];
}
export function useMarkerActions(
  state: ViewState,
  symbol: string,
  period: ChartPeriod,
  times: number[],
  instance: ChartInstance,
) {
  const actions = usePortfolioActions(state);
  const [selection, setSelection] = useState<Selection>();
  const [placing, place] = useState<string>();
  const book =
    !state.hidePositions && state.chartPrefs.tradeMarkers
      ? state.positions.find(item => item.symbol === symbol)
      : undefined;
  const hit = instance.menu?.marker;
  const hits =
    hit && book
      ? book.trades.filter(trade => trade.kind === hit.side && markerTime(trade, period, times) === hit.time)
      : [];
  const cancel = () => place(undefined);
  function choose(key: string, trade: Trade) {
    if (!book) return;
    setSelection(undefined);
    if (key === 'place') return place(trade.id);
    if (key === 'details') return setSelection({ key, ids: [trade.id] });
    actions.edit(book, trade, key === 'time' ? 'manual' : undefined);
  }
  const menu = hits.length
    ? {
        items: markerItems(period),
        select(key: string) {
          if (hits.length === 1) choose(key, hits[0]);
          else setSelection({ key, ids: hits.map(trade => trade.id) });
        },
      }
    : undefined;
  const selected = book?.trades.filter(trade => selection?.ids.includes(trade.id)) ?? [];
  const trade = book?.trades.find(item => item.id === placing);
  return {
    menu,
    actions,
    trade,
    cancel,
    selected,
    selection,
    choose,
    close: () => setSelection(undefined),
    book,
  };
}
export type MarkerActions = ReturnType<typeof useMarkerActions>;

function markerItems(period: ChartPeriod) {
  return [
    { key: 'details', label: '查看交易详情' },
    { key: 'time', label: '修改成交时间' },
    ...(period === 'intraday' ? [{ key: 'place', label: '在图中重新定位' }] : []),
    { key: 'edit', label: '编辑交易流水' },
  ];
}
