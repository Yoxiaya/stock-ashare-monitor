import { Button } from 'antd';
import { Plus } from 'lucide-react';
import { type ViewState } from '@/shared/domain';
import { selectPortfolio } from './portfolio-model';
import { PortfolioDialog } from './PortfolioDialog';
import { usePortfolioActions } from './usePortfolioActions';
import './positions.css';
import { PortfolioSummary } from './PortfolioSummary';
import { PortfolioTable } from './PortfolioTable';
export function Positions({ state }: { state: ViewState }) {
  const large = state.layout === 'expanded';
  const hidden = state.hidePositions;
  const actions = usePortfolioActions(state);
  const { editor, history, feesOpen, setEditor } = actions;
  const portfolio = selectPortfolio(state, Date.now());
  const { rows } = portfolio;
  const view = { portfolio, hidden, large, actions };
  return (
    <section id="positions-view" aria-label="持仓">
      <PortfolioSummary {...view} daily={state.positionPrefs.daily} />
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
