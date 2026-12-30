import { useLayoutEffect, useRef, useState } from 'react';
import { Select } from 'antd';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { chinaClock, type ViewState } from '@/shared/domain';
import { closedReport, type ClosedCycle, type ClosedStock } from '@/shared/positions';
import { amount, signedAmount, trend } from '@/renderer/format';
import { act } from '@/renderer/store/store';
import { ClosedDetail } from './ClosedDetail';
import { CostHistoryPage } from '../cost-history/CostHistoryPage';
import { ClosedList, useClosedSort } from './ClosedList';
import tools from '../tools.module.css';
import css from './closed.module.css';

type Props = { state: ViewState; back: () => void };
type Totals = ReturnType<typeof closedReport>['totals'];
const periods = ['全部时间', '本月', '本年'];
const groups = ['按周期', '按股票'];
const option = (value: string) => ({ value, label: value });

function Overview({ totals, stock }: { totals: Totals; stock?: ClosedStock }) {
  return (
    <section className={css.card}>
      <div className={css.line}>
        {stock ? stock.name + ' · ' + stock.symbol : '累计清仓盈亏（元）'}
        {totals.estimated && <span>含预估</span>}
      </div>
      <strong className={trend(totals.net)}>{signedAmount(totals.net)}</strong>
      <div className={css.line}>
        <span>
          清仓<b>{totals.count} 次</b>
        </span>
        <span>
          盈利<b>{totals.wins} 次</b>
        </span>
        <span>
          亏损<b>{totals.losses} 次</b>
        </span>
        <span>
          胜率<b>{totals.winRate == null ? '—' : totals.winRate.toFixed(2) + '%'}</b>
        </span>
        <span className={css.extra}>
          费用<b>{amount(totals.fees)}</b>
        </span>
      </div>
    </section>
  );
}

function useReport(state: ViewState) {
  const [period, setPeriod] = useState(periods[0]);
  const [group, setGroup] = useState(groups[0]);
  const [symbol, setSymbol] = useState<string>();
  const [id, setId] = useState<string>();
  const today = chinaClock(Date.now()).date;
  const since = period === '本月' ? today.slice(0, 7) : period === '本年' ? today.slice(0, 4) : '';
  const books = state.hidePositions
    ? []
    : state.positions.map(book => ({
        ...book,
        name: state.stocks.find(stock => stock.symbol === book.symbol)?.name || book.name,
      }));
  const report = closedReport(books, since, today);
  const stock = report.stocks.find(row => row.symbol === symbol);
  const cycle = report.cycles.find(row => row.id === id);
  function select(row: ClosedStock | ClosedCycle) {
    if ('cycles' in row) setSymbol(row.symbol);
    else setId(row.id);
  }
  function goBack(back: () => void) {
    if (cycle) return setId(undefined);
    if (stock) return setSymbol(undefined);
    back();
  }
  const rows = stock?.cycles ?? (group === '按周期' ? report.cycles : report.stocks);
  return {
    stock,
    cycle,
    rows,
    select,
    goBack,
    period,
    setPeriod,
    group,
    setGroup,
    totals: stock ?? report.totals,
  };
}

function Results({ view }: { view: ReturnType<typeof useReport> & { openHistory: () => void } }) {
  const order = useClosedSort();
  const stockOrder = useClosedSort();
  if (view.cycle) return <ClosedDetail cycle={view.cycle} onHistory={view.openHistory} />;
  return (
    <>
      {!view.stock && (
        <div className={css.filters}>
          <Select
            size="small"
            aria-label="清仓时间"
            value={view.period}
            options={periods.map(option)}
            onChange={view.setPeriod}
          />
          <Select
            size="small"
            aria-label="统计方式"
            value={view.group}
            options={groups.map(option)}
            onChange={view.setGroup}
          />
        </div>
      )}
      <Overview totals={view.totals} stock={view.stock} />
      <ClosedList rows={view.rows} select={view.select} order={view.stock ? stockOrder : order} />
      <details className={css.note}>
        <summary>统计说明</summary>
        按清仓日筛选，每次持股归零算一轮。胜率为盈利轮数占全部清仓轮数的比例。
        收益率为净盈亏除以最大净投入，按股票汇总时用各轮最大净投入之和。待补费用按当前费率估算。
      </details>
    </>
  );
}

export function ClosedPage({ state, back }: Props) {
  const report = useReport(state);
  const [history, setHistory] = useState(false);
  const view = { ...report, openHistory: () => setHistory(true) };
  const hidden = state.hidePositions;
  const title = view.cycle ? '清仓详情' : view.stock ? '历次清仓' : '清仓收益统计';
  const page = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
  }, [title, view.group, view.period]);
  if (history && view.cycle)
    return (
      <CostHistoryPage
        state={state}
        symbol={view.cycle.symbol}
        cycleId={view.cycle.id}
        back={() => setHistory(false)}
      />
    );
  return (
    <section ref={page} className={tools.page + ' ' + css.page} aria-label="清仓收益统计">
      <header className={css.bar}>
        <button className={tools.back} onClick={() => view.goBack(back)}>
          <ChevronLeft size={15} />
          {title}
        </button>
        <button
          className="icon-button"
          title={hidden ? '显示持仓数据' : '隐藏持仓数据'}
          onClick={() => void act({ type: 'position-privacy', mode: state.mode, hidden: !hidden })}
        >
          {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </header>
      {hidden ? <p className={css.empty}>持仓数据已隐藏</p> : <Results view={view} />}
    </section>
  );
}
