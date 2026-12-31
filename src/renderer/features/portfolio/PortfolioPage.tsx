import { useState } from 'react';
import { FundsPage } from './funds/FundsPage';
import { Button } from 'antd';
import { Plus } from 'lucide-react';
import { type ViewState } from '@/shared/domain';
import { selectPortfolio } from './portfolio-model';
import { PortfolioDialog } from './PortfolioDialog';
import { usePortfolioActions } from './usePortfolioActions';
import './positions.css';
import { PortfolioSummary } from './PortfolioSummary';
import { CalculatorPage } from './CalculatorPage';
import { PortfolioTable } from './PortfolioTable';
import { CostHistoryPage } from './cost-history/CostHistoryPage';
export function Positions({ state }: { state: ViewState }) {
  const [funds, openFunds] = useState(false);
  const large = state.layout === 'expanded';
  const hidden = state.hidePositions;
  const actions = usePortfolioActions(state);
  const { editor, history, feesOpen, setEditor } = actions;
  const portfolio = selectPortfolio(state, Date.now());
  if (funds) return <FundsPage state={state} back={() => openFunds(false)} />;
  if (actions.review)
    return (
      <CostHistoryPage
        state={state}
        key={state.mode}
        {...actions.review}
        back={() => actions.setReview(undefined)}
      />
    );
  if (actions.tool)
    return (
      <CalculatorPage
        state={state}
        portfolio={portfolio}
        tab={actions.tool.tab}
        symbol={actions.tool.symbol}
        back={() => actions.setTool(undefined)}
      />
    );
  const { rows } = portfolio;
  const view = { portfolio, hidden, large, actions };
  return (
    <section id="positions-view" aria-label="持仓">
      <PortfolioSummary {...view} openFunds={() => openFunds(true)} daily={state.positionPrefs.daily} />
      {!rows.length ? (
        <div className="positions-empty">
          <Plus size={22} />
          <b>暂无持仓</b>
          <span>手动记录，自动跟踪行情</span>
          <Button size="small" onClick={() => setEditor({ kind: 'opening' })}>
            添加持仓
          </Button>
        </div>
      ) : (
        <PortfolioTable {...view} prefs={state.positionPrefs} />
      )}
      {(feesOpen || history || editor) && (
        <PortfolioDialog state={state} portfolio={portfolio} actions={actions} />
      )}
    </section>
  );
}
