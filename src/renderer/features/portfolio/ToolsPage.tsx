import { ReviewPage } from './review/ReviewPage';
import { hasPendingTrades, fundsSummary } from '@/shared/positions';
import { FundsPage } from './funds/FundsPage';

import { useState } from 'react';
import {
  ArrowLeftRight,
  Wallet,
  ClipboardCheck,
  ChartNoAxesCombined,
  History,
  ChartPie,
  ChartLine,
  ChevronRight,
  ReceiptText,
  Target,
  type LucideIcon,
} from 'lucide-react';
import type { ViewState } from '@/shared/domain';
import { selectPortfolio } from './portfolio-model';
import { CalculatorPage } from './CalculatorPage';
import { FeeToolPage } from './PortfolioDialog';
import { ClosedPage } from './closed/ClosedPage';
import { CostHistoryPage } from './cost-history/CostHistoryPage';
import { toolNames, type Tool } from './ToolHeader';
import ui from './tools.module.css';

interface ToolRowProps {
  flagged?: boolean;
  tool: Tool;
  icon: LucideIcon;
  open: (tool: Tool) => void;
}

function ToolRow({ tool, icon: Icon, open, flagged }: ToolRowProps) {
  return (
    <button type="button" className={ui.row} onClick={() => open(tool)}>
      <Icon size={16} />
      <span>{toolNames[tool]}</span>
      {flagged && <i className="fee-dot" aria-label="有待核对数据" />}
      <ChevronRight size={14} />
    </button>
  );
}

export function ToolsPage({ state }: { state: ViewState }) {
  const [tool, open] = useState<Tool>();
  const back = () => open(undefined);
  if (tool === '数据核对') return <ReviewPage key={state.mode} state={state} back={back} />;
  if (tool === '资金管理') return <FundsPage state={state} back={back} />;
  if (tool === '成本变化' || tool === '持仓周期')
    return <CostHistoryPage tab={tool} key={state.mode} state={state} back={back} />;
  if (tool === '清仓统计') return <ClosedPage key={state.mode} state={state} back={back} />;
  if (tool) {
    const portfolio = selectPortfolio(state, Date.now());
    if (tool === '费用统计') return <FeeToolPage state={state} portfolio={portfolio} back={back} />;
    return <CalculatorPage state={state} portfolio={portfolio} tab={tool} back={back} />;
  }
  const flagged =
    !state.hidePositions &&
    (hasPendingTrades(state.positions) ||
      (!!state.funds && fundsSummary(state.funds, state.positions, null).cash < 0));
  return (
    <section className={ui.page} aria-label="工具">
      <h3>交易计算</h3>
      <div className={ui.list}>
        <ToolRow tool="加减仓" icon={ChartNoAxesCombined} open={open} />
        <ToolRow tool="做 T" icon={ArrowLeftRight} open={open} />
        <ToolRow tool="成本反推" icon={Target} open={open} />
      </div>
      <h3>数据分析</h3>
      <div className={ui.list}>
        <ToolRow tool="数据核对" icon={ClipboardCheck} open={open} flagged={flagged} />
        <ToolRow tool="资金管理" icon={Wallet} open={open} />
        <ToolRow tool="费用统计" icon={ReceiptText} open={open} />
        <ToolRow tool="持仓周期" icon={History} open={open} />
        <ToolRow tool="清仓统计" icon={ChartPie} open={open} />
        <ToolRow tool="成本变化" icon={ChartLine} open={open} />
      </div>
    </section>
  );
}
