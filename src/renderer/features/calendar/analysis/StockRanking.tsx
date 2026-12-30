import { useState } from 'react';
import { needsFee, type ProfitReport, type RankedStock } from '@/shared/positions';
import { amount, holdingPrice, signedAmount, trend, clock } from '@/renderer/format';
import css from './analysis.module.css';

const columns = { name: '股票', daily: '区间盈亏', net: '做 T 净收益', fees: '费用', count: '笔数' };
type Column = keyof typeof columns;
const filters = ['全部', '盈利', '亏损'] as const;
type Filter = (typeof filters)[number];

function useRanking(stocks: RankedStock[]) {
  const [sort, setSort] = useState<{ key: Column; desc: boolean }>({ key: 'daily', desc: true });
  const [filter, setFilter] = useState<Filter>('全部');
  const rows = stocks.filter(
    ({ daily }) => filter === '全部' || (daily !== null && (filter === '盈利' ? daily > 0 : daily < 0)),
  );
  const sorted = rows.toSorted((left, right) => {
    const first = left[sort.key],
      second = right[sort.key];
    if (first === second) return left.symbol.localeCompare(right.symbol);
    if (first === null) return 1;
    if (second === null) return -1;
    const result =
      typeof first === 'number' && typeof second === 'number'
        ? first - second
        : String(first).localeCompare(String(second), 'zh-CN');
    return sort.desc ? -result : result;
  });
  function toggle(key: Column) {
    setSort({ key, desc: key === sort.key ? !sort.desc : key !== 'name' });
  }
  return { sort, toggle, sorted, filter, setFilter };
}

export function StockRanking({
  stocks,
  select,
}: {
  stocks: RankedStock[];
  select: (symbol: string) => void;
}) {
  const { sort, toggle, sorted, filter, setFilter } = useRanking(stocks);
  return (
    <section className={css.block}>
      <h3>
        个股盈亏排行
        <div className={css.switches}>
          {filters.map(label => (
            <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
              {label}
            </button>
          ))}
        </div>
      </h3>
      <div className={css.scroller}>
        <table>
          <RankingHead sort={sort} toggle={toggle} />
          <tbody>
            {sorted.map(stock => (
              <tr key={stock.symbol} onClick={() => select(stock.symbol)}>
                <td>
                  <button title={stock.symbol}>{stock.name}</button>
                </td>
                <td className={trend(stock.daily)}>{signedAmount(stock.daily)}</td>
                <td className={trend(stock.net)}>{signedAmount(stock.net)}</td>
                <td>{amount(stock.fees)}</td>
                <td>{stock.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!sorted.length && <p>暂无匹配记录</p>}
    </section>
  );
}

export function StockTrades({ report }: { report: ProfitReport }) {
  return (
    <section className={css.block}>
      <h3>
        买卖流水 <small>{report.trades.length} 笔</small>
      </h3>
      <div className={css.scroller}>
        <table>
          <thead>
            <tr>
              <th>成交时间</th>
              <th>方向</th>
              <th>股数</th>
              <th>成交价</th>
              <th>费用</th>
            </tr>
          </thead>
          <tbody>
            {report.trades.map(trade => (
              <tr key={trade.id}>
                <td>
                  {trade.day} {clock.format(trade.at)}
                </td>
                <td className={trade.kind === 'buy' ? 'up' : 'down'}>
                  {trade.kind === 'buy' ? '买入' : '卖出'}
                </td>
                <td>{trade.quantity}</td>
                <td>{holdingPrice(trade.price)}</td>
                <td>
                  {needsFee(trade)
                    ? '待补'
                    : amount(trade.fee) + (trade.feeSource === 'estimated' ? ' *' : '')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!report.trades.length && <p>区间内暂无买卖流水</p>}
    </section>
  );
}
function RankingHead({ sort, toggle }: Pick<ReturnType<typeof useRanking>, 'sort' | 'toggle'>) {
  return (
    <thead>
      <tr>
        {(Object.keys(columns) as Column[]).map(key => (
          <th key={key}>
            <button onClick={() => toggle(key)}>
              {columns[key]}
              {key === sort.key ? (sort.desc ? ' ↓' : ' ↑') : ''}
            </button>
          </th>
        ))}
      </tr>
    </thead>
  );
}
