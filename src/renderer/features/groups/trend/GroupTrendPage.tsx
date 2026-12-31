import { useState } from 'react';
import { Select } from 'antd';
import { ChevronLeft, ArrowDown, ArrowUp, RefreshCw } from 'lucide-react';
import type { ViewState, Group } from '@/shared/domain';
import {
  groupTrend,
  trendPeriods,
  type TrendTarget,
  type TrendPeriod,
  type TrendResult,
} from '@/shared/domain/group-trend';
import { percent, trend } from '@/renderer/format';
import { useUi, update, selectStock } from '@/renderer/store/store';
import { useGroupSeries } from './useGroupSeries';
import { TrendPlot } from './TrendPlot';
import css from './trend.module.css';

const MAX_COMPARISONS = 3;
function comparisons(state: ViewState, group: Group, names: Map<string, string>): TrendTarget[] {
  const groups = state.groups.filter(item => item.id !== group.id && item.symbols.length);
  const stocks = group.symbols.map(symbol => ({
    id: symbol,
    name: names.get(symbol) || symbol,
    symbols: [symbol],
  }));
  return [...groups, ...stocks];
}

function Ranking({
  result,
  names,
  open,
}: {
  result: TrendResult;
  names: Map<string, string>;
  open: (symbol: string) => void;
}) {
  const [descending, setDescending] = useState(true);
  const rows = result.rows.toSorted((left, right) => {
    if (left.change == null) return right.change == null ? 0 : 1;
    if (right.change == null) return -1;
    return (right.change - left.change) * (descending ? 1 : -1);
  });
  return (
    <section className={css.ranking} aria-label="成分股排行">
      <button className={css.order} onClick={() => setDescending(!descending)}>
        成分股 · {rows.length}
        <span>涨跌幅 {descending ? <ArrowDown size={11} /> : <ArrowUp size={11} />}</span>
      </button>
      {rows.map(({ symbol, change }) => (
        <button className={css.row} key={symbol} onClick={() => open(symbol)}>
          <span>{names.get(symbol) || symbol}</span>
          <small>{symbol}</small>
          <b className={trend(change)}>{percent(change)}</b>
        </button>
      ))}
    </section>
  );
}

function Overview({ result, period }: { result: TrendResult; period: TrendPeriod }) {
  const value = result.lines[0].samples.at(-1)?.value ?? null;
  return (
    <>
      <div className={css.summary}>
        <b className={trend(value)}>{percent(value)}</b>
        <span className="up">涨 {result.up}</span>
        <span className="down">跌 {result.down}</span>
        <span>平 {result.flat}</span>
      </div>
      <TrendPlot result={result} period={period} />
      {result.partial && <small>历史不足，按可用区间计算</small>}
      <div className={css.stats}>
        <span>{period === '分时' ? result.date : '当前成员回算'}</span>
        <span>
          高 <b className={trend(result.high)}>{percent(result.high)}</b>
        </span>
        <span>
          低 <b className={trend(result.low)}>{percent(result.low)}</b>
        </span>
      </div>
    </>
  );
}

function Coverage({
  source,
  names,
}: {
  source: ReturnType<typeof useGroupSeries>;
  names: Map<string, string>;
}) {
  const errors = Object.entries(source.failures);
  if (source.pending) return <small>正在加载 · 剩余 {source.pending} 只</small>;
  if (!errors.length) return null;
  return (
    <details className={css.errors}>
      <summary>
        {errors.length} 只请求失败 · {errors[0][1]}
      </summary>
      {errors.map(([symbol, error]) => (
        <div key={symbol}>
          {names.get(symbol) || symbol} · {error}
        </div>
      ))}
    </details>
  );
}

function useTrend(state: ViewState, group: Group) {
  const [period, setPeriod] = useState<TrendPeriod>('分时');
  const [selected, select] = useState<string[]>([]);
  const names = new Map(state.stocks.map(stock => [stock.symbol, stock.name]));
  const choices = comparisons(state, group, names);
  const extra = selected.flatMap(id => choices.filter(item => item.id === id));
  const targets = state.layout === 'expanded' ? [group, ...extra] : [group];
  const symbols = [...new Set(targets.flatMap(item => item.symbols))];
  const source = useGroupSeries({
    symbols,
    mode: state.mode,
    kind: period === '分时' ? 'intraday' : 'daily',
    session: state.session,
    active: state.activeSession,
    authorized: state.authorized,
  });
  const result = groupTrend({ period, targets, series: source.series, quotes: state.quotes });
  return { period, setPeriod, names, source, result, choices, extra, select };
}

function Heading({ group, source }: { group: Group; source: ReturnType<typeof useGroupSeries> }) {
  return (
    <header className={css.header}>
      <button onClick={() => update({ view: 'groups' })}>
        <ChevronLeft size={15} />
        <strong>{group.name}</strong>
      </button>
      <span>等权</span>
      <button aria-label="刷新分组走势" disabled={!!source.pending} onClick={source.refresh}>
        <RefreshCw size={13} />
      </button>
    </header>
  );
}
function Formula({ period }: { period: TrendPeriod }) {
  return (
    <details className={css.note}>
      <summary>{period === '分时' ? '分时 · 较昨收' : '前复权 · 截至已收盘日'} · 计算说明</summary>
      分时按各股相对昨收的涨跌幅等权平均。历史按当前成员回算，以图中首日收盘价为基准，5
      日包含前一交易日基准点。仅统计有基准和有效价格的成员，缺少中间报价时沿用此前价格。曲线高低为组内平均涨跌幅的区间极值。图例显示参与数
      / 总数。
    </details>
  );
}
function TrendContent({ state, group }: { state: ViewState; group: Group }) {
  const { period, setPeriod, names, source, result, choices, extra, select } = useTrend(state, group);
  const options = choices.map(item => ({
    label: (group.symbols.includes(item.id) ? '个股 · ' : '分组 · ') + item.name,
    value: item.id,
  }));
  return (
    <section className={css.page} aria-label="分组走势">
      <Heading group={group} source={source} />
      <div className={css.content}>
        <div className={css.primary}>
          <nav className={css.periods}>
            {trendPeriods.map(item => (
              <button key={item} aria-pressed={period === item} onClick={() => setPeriod(item)}>
                {item}
              </button>
            ))}
          </nav>
          {state.layout === 'expanded' && (
            <Select
              mode="multiple"
              size="small"
              aria-label="对比走势"
              placeholder="对比分组或成分股（最多 3 条）"
              maxCount={MAX_COMPARISONS}
              options={options}
              optionFilterProp="label"
              allowClear
              value={extra.map(item => item.id)}
              onChange={select}
            />
          )}
          <Overview key={period} period={period} result={result} />
          <Coverage source={source} names={names} />
          <Formula period={period} />
        </div>
        <Ranking
          result={result}
          names={names}
          open={symbol => selectStock(state, symbol, 'trend', group.id)}
        />
      </div>
    </section>
  );
}

export function GroupTrendPage({ state }: { state: ViewState }) {
  const id = useUi(store => store.originGroup);
  const group = state.groups.find(item => item.id === id);
  if (!group?.symbols.length)
    return (
      <section className={css.page}>
        <button onClick={() => update({ view: 'groups' })}>‹ 返回分组</button> 分组已移除或暂无成员
      </section>
    );
  return <TrendContent key={group.id} state={state} group={group} />;
}
