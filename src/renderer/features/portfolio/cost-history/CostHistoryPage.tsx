import { useState } from 'react';
import { Select } from 'antd';
import { chinaClock, type ViewState } from '@/shared/domain';
import {
  calculateClosedCycle,
  costSummary,
  holdingCycles,
  positionValue,
  type PositionBook,
} from '@/shared/positions';
import { ToolHeader } from '../ToolHeader';
import tools from '../tools.module.css';
import css from './history.module.css';
import { CostReview } from './CostReview';

interface Props {
  state: ViewState;
  symbol?: string;
  cycleId?: string;
  back: () => void;
}

function cycleOptions(book: PositionBook) {
  const cycles = [...holdingCycles(book.trades)].toReversed();
  return cycles.map((cycle, index) => {
    const start = cycle.trades[0].day;
    const end = cycle.trades.at(-1)!.day;
    const label = cycle.closed
      ? '第' + (cycles.length - index) + '轮 · ' + start + ' 至 ' + end
      : '持仓中 · ' + start;
    return { ...cycle, value: cycle.id, label };
  });
}

function History({ state, symbol, cycleId }: Omit<Props, 'back'>) {
  const [selection, select] = useState({ symbol, cycleId });
  const books = state.positions.filter(book => book.trades.length);
  const book = books.find(item => item.symbol === selection.symbol) ?? books[0];
  if (!book) return <p>暂无持仓流水</p>;
  const options = books.map(item => {
    const name = state.stocks.find(stock => stock.symbol === item.symbol)?.name || item.name;
    return { label: name ? name + ' · ' + item.symbol : item.symbol, value: item.symbol };
  });
  const cycles = cycleOptions(book);
  const current = cycles.find(cycle => cycle.id === selection.cycleId) ?? cycles[0];
  const settlement = current.closed ? calculateClosedCycle(book, current.trades) : null;
  const summary = costSummary(settlement?.trades ?? current.trades);
  const large = state.layout === 'expanded';
  const end = current.closed ? current.trades.at(-1)!.day : chinaClock(Date.now()).date;
  return (
    <>
      <div className={css.selectors}>
        <Select
          size="small"
          aria-label="选择股票"
          showSearch
          optionFilterProp="label"
          options={options}
          value={book.symbol}
          onChange={value => select({ symbol: value, cycleId: undefined })}
        />
        <Select
          size="small"
          aria-label="持仓周期"
          options={cycles.map(({ label, value }) => ({ label, value }))}
          value={current.id}
          onChange={value => select({ symbol: book.symbol, cycleId: value })}
        />
      </div>
      <CostReview
        key={book.symbol + current.id + large}
        summary={summary}
        closed={current.closed}
        symbol={book.symbol}
        end={end}
        profit={settlement?.net ?? positionValue(book, state.quotes[book.symbol], end).floating}
        large={large}
      />
    </>
  );
}

export function CostHistoryPage({ state, back, ...selected }: Props) {
  return (
    <section className={tools.page + ' ' + css.page} aria-label="成本变化曲线">
      <ToolHeader tab="成本变化" back={back} />
      {state.hidePositions ? <p>持仓数据已隐藏</p> : <History state={state} {...selected} />}
    </section>
  );
}
