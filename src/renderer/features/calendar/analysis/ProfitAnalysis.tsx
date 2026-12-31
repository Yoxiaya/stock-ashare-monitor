import { AssetChart } from '../../portfolio/funds/AssetChart';
import { selectPortfolio } from '../../portfolio/portfolio-model';
import { useMemo, useState } from 'react';
import { chinaClock, type ViewState } from '@/shared/domain';
import { analyzeProfit, type FeeRange, type ProfitReport } from '@/shared/positions';
import { AnalysisHeader } from './AnalysisHeader';
import { usePeriod } from './useAnalysis';
import { ProfitChart } from './ProfitChart';
import { Overview, TradingStats, TripStats } from './Statistics';
import { StockRanking, StockTrades } from './StockRanking';
import css from './analysis.module.css';

type Source = Pick<ViewState, 'positions' | 'profits'>;
type AnalysisProps = Source & { range: FeeRange; large: boolean };

function useReport({ positions, profits, range }: AnalysisProps, symbol: string) {
  // 报价广播会重新拷贝快照。只在分析数据变化时重算，避免打断悬停。
  const data = JSON.stringify({ positions, profits });
  const { start, end } = range;
  return useMemo(() => {
    const source: Source = JSON.parse(data);
    return analyzeProfit(source.profits, source.positions, { start, end }, symbol);
  }, [data, start, end, symbol]);
}

function Distribution({ report }: { report: ProfitReport }) {
  const { wins, losses, flat } = report.summary;
  if (!report.points.length) return null;
  return (
    <div aria-label="盈亏天数分布" className={css.strip}>
      <span style={{ flex: wins, background: 'var(--red)' }} title={'盈利 ' + wins + ' 天'} />
      <span style={{ flex: flat, background: 'var(--muted)' }} title={'持平 ' + flat + ' 天'} />
      <span style={{ flex: losses, background: 'var(--green)' }} title={'亏损 ' + losses + ' 天'} />
    </div>
  );
}

function Results(props: AnalysisProps) {
  const [symbol, select] = useState('');
  const { large } = props;
  const report = useReport(props, symbol);
  const stock = report.stocks.find(row => row.symbol === symbol);
  return (
    <>
      {symbol && (
        <div className={css.stock}>
          <button onClick={() => select('')}>‹ 全部股票</button>
          <strong>
            {stock?.name} {symbol}
          </strong>
        </div>
      )}
      <Overview report={report} large={large} />
      {large && <Distribution report={report} />}
      <div className={css.layout}>
        <div>
          <ProfitChart key={symbol} report={report} large={large} />
          {large &&
            (symbol ? (
              <StockTrades report={report} />
            ) : (
              <StockRanking stocks={report.stocks} select={select} />
            ))}
        </div>
        {large && (
          <aside>
            <TradingStats report={report} />
            <TripStats report={report} />
          </aside>
        )}
      </div>
      <small className={css.note}>
        {large
          ? '仅统计有记录的日期，缺失不补零。交易按区间内流水统计，费用和做 T 收益不再加减。'
          : '仅统计有记录的日期 · 放大查看明细'}
        {(report.fees.estimatedCount > 0 || report.fees.pending > 0) && ' * 含估算或待补费用。'}
      </small>
    </>
  );
}

export function ProfitAnalysis({ state }: { state: ViewState }) {
  const [assets, toggle] = useState(false);
  const report =
    assets && state.funds && !state.hidePositions ? selectPortfolio(state, Date.now()).funds : null;
  const filter = usePeriod(chinaClock(Date.now()).date);
  const large = state.layout === 'chart';
  const { start, end } = filter.range;
  return (
    <section className={large ? css.workspace : css.compact} aria-label="盈亏分析报告">
      <AnalysisHeader state={state} filter={filter} />
      {state.profitError && <p role="alert">部分盈亏记录读写失败</p>}
      {state.funds && !state.hidePositions && (
        <button onClick={() => toggle(!assets)}>{assets ? '返回持仓盈亏' : '账户资产走势'}</button>
      )}
      {report && state.funds ? (
        <AssetChart report={report} account={state.funds} books={state.positions} />
      ) : !filter.valid ? (
        <p role="alert">请选择有效日期，结束日期不能晚于今天</p>
      ) : state.hidePositions ? (
        <p>盈亏已隐藏</p>
      ) : (
        <Results
          key={[state.mode, start, end].join(':')}
          large={large}
          positions={state.positions}
          profits={state.profits}
          range={filter.range}
        />
      )}
    </section>
  );
}
