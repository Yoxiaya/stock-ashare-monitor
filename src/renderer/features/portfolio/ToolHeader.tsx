import { ChevronLeft } from 'lucide-react';
import type { CalculatorTab } from './calculator-draft';
import ui from './tools.module.css';

export type Tool = CalculatorTab | '费用统计';
export const toolNames: Record<Tool, string> = {
  加减仓: '加减仓试算',
  '做 T': '做 T 试算',
  成本反推: '目标成本反推',
  费用统计: '交易费用统计',
};

export function ToolHeader({ tab, back }: { tab: Tool; back: () => void }) {
  return (
    <button className={ui.back} type="button" onClick={back} aria-label={'返回 · ' + toolNames[tab]}>
      <ChevronLeft size={15} />
      {toolNames[tab]}
    </button>
  );
}
