import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ViewState } from '@/shared/domain';
import { pendingTrades, reviewFilters, timeSource, type ReviewFilter } from '@/shared/positions';
import { amount, holdingPrice, minuteClock } from '@/renderer/format';
import { ToolHeader } from '../ToolHeader';
import { PortfolioDialog } from '../PortfolioDialog';
import { usePortfolioActions, type PortfolioActions } from '../usePortfolioActions';
import { selectPortfolio, kinds } from '../portfolio-model';
import { FundsPage } from '../funds/FundsPage';
import { BalanceCheck } from './BalanceCheck';
import ui from '../tools.module.css';
import css from './review.module.css';

type Pending = ReturnType<typeof pendingTrades>;
function PendingList({ rows, edit }: { rows: Pending; edit: PortfolioActions['edit'] }) {
  const [filter, select] = useState<ReviewFilter>('全部');
  const count = (label: ReviewFilter) =>
    label === '全部' ? rows : rows.filter(row => row.issues.includes(label));
  if (!rows.length) return <p>没有待确认的交易</p>;
  return (
    <>
      <div className={css.filters}>
        {reviewFilters.map(label => (
          <button key={label} aria-pressed={filter === label} onClick={() => select(label)}>
            {label} {count(label).length}
          </button>
        ))}
      </div>
      {!count(filter).length && <small>该类交易已全部核对</small>}
      {count(filter).map(({ book, trade, issues }) => (
        <button
          className={css.trade}
          key={book.symbol + trade.id}
          onClick={() => edit(book, trade, issues.includes('时间待确认') ? 'manual' : undefined)}
        >
          <span>
            {trade.day} · {minuteClock.format(trade.timing?.at ?? trade.at)} · {timeSource(trade)}
          </span>
          <b>
            {book.name || book.symbol} · {kinds[trade.kind]} {trade.quantity} 股 × {holdingPrice(trade.price)}
          </b>
          <span>
            {issues.join(' · ')}
            {issues.includes('费用预估') && ' ' + amount(trade.fee) + ' 元'}
          </span>
          <ChevronRight size={14} />
        </button>
      ))}
    </>
  );
}
function ReviewContent({ state, openFunds }: { state: ViewState; openFunds: () => void }) {
  const actions = usePortfolioActions(state);
  const portfolio = selectPortfolio(state, Date.now());
  const rows = pendingTrades(state.positions);
  const funds = portfolio.funds;
  return (
    <div className={css.body}>
      <details className={css.card}>
        <summary>
          待确认交易 <b>{rows.length} 笔</b>
        </summary>
        <PendingList rows={rows} edit={actions.edit} />
      </details>
      {funds && funds.cash < 0 && (
        <button className={css.warning} onClick={openFunds}>
          可用资金为负 · {amount(funds.cash)} 元，查看流水 ›
        </button>
      )}
      {funds ? (
        <BalanceCheck
          funds={funds}
          mode={state.mode}
          openFunds={openFunds}
          hasWarning={portfolio.rows.some(row => !!row.warning)}
        />
      ) : (
        <div className={css.card}>
          <b>资金对账</b>
          <p>启用资金管理后即可核对总资产和可用资金。</p>
          <button className={css.link} onClick={openFunds}>
            去启用资金管理 ›
          </button>
        </div>
      )}
      {actions.editor && <PortfolioDialog state={state} actions={actions} portfolio={portfolio} />}
    </div>
  );
}
export function ReviewPage({ state, back }: { state: ViewState; back: () => void }) {
  const [managing, manage] = useState(false);
  if (managing) return <FundsPage state={state} back={() => manage(false)} />;
  return (
    <section className={ui.page} aria-label="数据核对">
      <ToolHeader tab="数据核对" back={back} />
      {state.hidePositions ? (
        <p>数据已隐藏，请先在持仓页显示持仓。</p>
      ) : (
        <ReviewContent state={state} openFunds={() => manage(true)} />
      )}
    </section>
  );
}
