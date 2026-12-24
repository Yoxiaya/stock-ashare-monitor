import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Select } from 'antd';
import { quoteChangeAmount, quoteValue, sortWatch } from '@/shared/domain';
import type { ViewState } from '@/shared/domain';
import { amount, percent, signedAmount, status, trend } from '@/renderer/format';
import { quantityOf } from '@/shared/positions';
import { useIntraday } from '@/renderer/features/stock-detail/useIntraday';
import { ChartWorkspace } from '@/renderer/features/chart/ChartWorkspace';
import { act, update, useUi } from '@/renderer/store/store';

// 独立大图模式：复用当前窗口，完整周期工具栏与最多三个副图；来源布局由主进程保存还原。
import { matchesStock } from '@/renderer/security-search';

type PageProps = { state: ViewState; symbol: string };
function useSymbolNavigation({ state, symbol }: PageProps) {
  const origin = useUi(s => s.origin);
  const originGroup = useUi(s => s.originGroup);
  const filter =
    useUi(s => s.search)
      ?.trim()
      .toLowerCase() ?? '';
  const group = state.groups.find(item => item.id === originGroup);
  const rows = group
    ? group.symbols.flatMap(id => state.stocks.filter(item => item.symbol === id))
    : state.stocks.filter(item => item.pinned && matchesStock(item, filter));
  const symbols =
    origin === 'positions'
      ? state.positions.filter(book => quantityOf(book) > 0).map(book => book.symbol)
      : sortWatch(rows, state.quotes, group ? state.sorts.members : state.sorts.watch).map(
          item => item.symbol,
        );
  const list = symbols.includes(symbol) ? symbols : [symbol, ...symbols];
  const index = list.indexOf(symbol);
  const jump = (value?: string) => {
    if (!value) return;
    const stock = state.stocks.find(item => item.symbol === value);
    if (stock) update({ selected: value });
  };
  return { list, index, jump };
}
function SymbolNavigation({ state, symbol }: PageProps) {
  const { list, index, jump } = useSymbolNavigation({ state, symbol });
  return (
    <>
      <button
        className="period-tab"
        disabled={index <= 0}
        aria-label="上一只"
        onClick={() => index > 0 && jump(list[index - 1])}
      >
        <ChevronRight size={12} style={{ transform: 'rotate(180deg)' }} />
      </button>
      <span className="chart-pos">
        {list.length ? index + 1 : 0}/{list.length}
      </span>
      <button
        className="period-tab"
        disabled={index < 0 || index >= list.length - 1}
        aria-label="下一只"
        onClick={() => jump(list[index + 1])}
      >
        <ChevronRight size={12} />
      </button>
      <Select
        size="small"
        showSearch
        optionFilterProp="label"
        style={{ width: 148 }}
        value={symbol || undefined}
        placeholder="跳转股票"
        onChange={jump}
        listHeight={160}
        options={state.stocks.map(item => ({
          value: item.symbol,
          label: [item.name, item.symbol].filter(Boolean).join(' · '),
        }))}
      />
    </>
  );
}
export function ChartPage({ state, symbol }: { state: ViewState; symbol: string }) {
  const intraday = useIntraday(state, symbol);
  const detail = state.detail?.symbol === symbol ? state.detail : null;
  const quote = state.quotes[symbol];
  const stock = state.stocks.find(item => item.symbol === symbol);
  const delta = quote ? quoteChangeAmount(quote) : null;
  const change = quote ? quoteValue(quote, 'change') : null;
  return (
    <div className="chart-page">
      <div className="chart-page-head">
        <button className="text-button" onClick={() => void act({ type: 'exit-chart' })}>
          <ChevronLeft size={14} />
          退出大图
        </button>
        <strong className="chart-name">{stock?.name || symbol}</strong>
        <span className="tag">{symbol}</span>
        <span className="chart-price">{amount(quote?.price, symbol)}</span>
        <span className={'chart-delta ' + trend(delta)}>
          {signedAmount(delta, symbol)} {percent(change)}
        </span>
        <span className="chart-status">{status(state, symbol, quote)}</span>
        <span className="flex-spacer" />
        <SymbolNavigation state={state} symbol={symbol} />
      </div>
      <ChartWorkspace state={state} symbol={symbol} detail={detail} intraday={intraday} big />
    </div>
  );
}
