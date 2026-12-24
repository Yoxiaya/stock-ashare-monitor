import { ChevronRight } from 'lucide-react';
import { feeReport, type FeeReport } from '@/shared/positions';
import { amount, signedAmount, trend } from '@/renderer/format';
import type { Portfolio } from '../portfolio-model';
import { FeeRangePicker, type useFeeRange } from './FeeRangePicker';
import css from './fees.module.css';

interface Props {
  portfolio: Portfolio;
  hidden: boolean;
  filter: ReturnType<typeof useFeeRange>;
  select: (symbol: string) => void;
}

function FeeOverview({ totals }: { totals: FeeReport['totals'] }) {
  return (
    <section className={css.overview}>
      <div className={css.line}>
        <span>交易费用（元）</span>
        <span>{totals.count} 笔</span>
      </div>
      <strong>{amount(totals.total)}</strong>
      <div className={css.line}>
        <span>成交金额</span>
        <b>{amount(totals.turnover)}</b>
      </div>
      <div className={css.line}>
        <span>买入 {amount(totals.buy)}</span>
        <span>卖出 {amount(totals.sell)}</span>
      </div>
    </section>
  );
}

function FeeDetails({ totals }: { totals: FeeReport['totals'] }) {
  return (
    <section className={css.section}>
      <div className={css.line}>
        <span className="fee-confirmed">已确认 · {totals.confirmedCount} 笔</span>
        <b>{amount(totals.confirmed)}</b>
      </div>
      <div className={css.line}>
        <span className="fee-estimated">预估 · {totals.estimatedCount} 笔</span>
        <b>{amount(totals.estimated)}</b>
      </div>
      {!!totals.legacyCount && (
        <div className={css.line}>
          <span>历史未分类 · {totals.legacyCount} 笔</span>
          <b>{amount(totals.legacy)}</b>
        </div>
      )}
      {!!totals.pending && <div className="fee-note">待补 {totals.pending} 笔 · 暂按 0 元计</div>}
      <details>
        <summary>费用构成</summary>
        <div className={css.line}>
          佣金<b>{amount(totals.commission)}</b>
        </div>
        <div className={css.line}>
          印花税<b>{amount(totals.stampDuty)}</b>
        </div>
        <div className={css.line}>
          过户费<b>{amount(totals.transfer)}</b>
        </div>
        <div className={css.line}>
          未拆分<b>{amount(totals.unallocated)}</b>
        </div>
        <small>仅预估费用有分项，手填与旧流水按总额统计。</small>
      </details>
    </section>
  );
}

function TripFees({ trips }: { trips: FeeReport['trips'] }) {
  if (!trips.hasTrips) return null;
  return (
    <section className={css.section}>
      <h4>做 T 分析</h4>
      <div className={css.line}>
        毛盈亏<b>{signedAmount(trips.gross)}</b>
      </div>
      <div className={css.line}>
        分摊费用<b>{amount(trips.fees)}</b>
      </div>
      <div className={css.line}>
        净盈亏<b className={trend(trips.net)}>{signedAmount(trips.net)}</b>
      </div>
      {trips.ratio != null && (
        <div className={css.line}>
          费用占毛利润<b>{trips.ratio.toFixed(2)}%</b>
        </div>
      )}
      <small>仅计日内配对部分，费用已含在总额中。{trips.pending && '有费用待补。'}</small>
    </section>
  );
}

function Report({ report, select }: { report: FeeReport; select: (symbol: string) => void }) {
  if (!report.stocks.length) return <p>这段时间暂无买卖流水</p>;
  return (
    <>
      <FeeOverview totals={report.totals} />
      <FeeDetails totals={report.totals} />
      <section className={css.section}>
        <h4>按股票统计</h4>
        {report.stocks.map(stock => (
          <button
            key={stock.symbol}
            className={css.stock}
            title={stock.symbol}
            onClick={() => select(stock.symbol)}
          >
            <span>{stock.name || stock.symbol}</span>
            <small>{stock.count} 笔</small>
            <b>{amount(stock.total)}</b>
            <ChevronRight size={12} />
          </button>
        ))}
      </section>
      <TripFees trips={report.trips} />
    </>
  );
}

export function FeeAnalysis({ portfolio, hidden, filter, select }: Props) {
  const books = portfolio.all.map(row => ({ ...row.book, name: row.name }));
  return (
    <>
      {hidden ? (
        <p>请先显示持仓数据，再查看费用。</p>
      ) : (
        <div className={css.panel}>
          <FeeRangePicker filter={filter} />
          {filter.valid ? (
            <Report report={feeReport(books, filter.range)} select={select} />
          ) : (
            <p role="alert">请选择有效的起止日期，结束日期不能晚于今天。</p>
          )}
        </div>
      )}
    </>
  );
}
