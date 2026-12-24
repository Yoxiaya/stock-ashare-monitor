import { Modal } from 'antd';
import { useState } from 'react';
import type { ViewState } from '@/shared/domain';
import ui from '@/renderer/app/shell.module.css';
import { FeeAnalysis } from './fees/FeeAnalysis';
import { useFeeRange } from './fees/FeeRangePicker';
import { TradeEditor } from './TradeEditor';
import { TradeHistory } from './TradeHistory';
import type { Editor, Portfolio } from './portfolio-model';
import type { PortfolioActions } from './usePortfolioActions';

interface Props {
  state: ViewState;
  portfolio: Portfolio;
  actions: PortfolioActions;
}

function editorTitle(editor: Editor) {
  if (editor.trade) return '编辑流水';
  if (!editor.book) return '添加持仓';
  return editor.kind === 'sell' ? '减仓' : '加仓';
}

function dialogTitle({ editor, history, feesOpen }: PortfolioActions, back: () => void) {
  if (editor && history)
    return (
      <button className="fee-back" onClick={back}>
        ‹ 交易流水 · 编辑
      </button>
    );
  if (editor) return editorTitle(editor);
  if (history && feesOpen)
    return (
      <button className="fee-back" onClick={back}>
        ‹ 费用分析 · 交易流水
      </button>
    );
  return history ? '交易流水' : '费用分析';
}

// 保留上一级内容和滚动容器，返回时不重新挂载 Modal，也不丢失筛选或展开状态。
export function PortfolioDialog({ state, portfolio, actions }: Props) {
  const { editor, history, feesOpen, setEditor, setHistory, setFeesOpen } = actions;
  const [busy, setBusy] = useState(false);
  const filter = useFeeRange(portfolio.day);
  const hidden = state.hidePositions;
  const saveState = { busy, setBusy, close: () => setEditor(undefined) };
  function back() {
    if (busy) return;
    if (editor) return setEditor(undefined);
    if (history) return setHistory(undefined);
    setFeesOpen(false);
  }
  return (
    <Modal
      open
      centered
      width={feesOpen ? 366 : history ? 390 : 324}
      title={dialogTitle(actions, back)}
      className={ui.dialog}
      footer={null}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
      onCancel={back}
    >
      {feesOpen && (
        <div className={ui.dialogPage} hidden={!!history || !!editor}>
          <FeeAnalysis portfolio={portfolio} hidden={hidden} filter={filter} select={setHistory} />
        </div>
      )}
      {history && (
        <div className={ui.dialogPage} hidden={!!editor}>
          <TradeHistory
            history={history}
            range={feesOpen ? filter.range : undefined}
            all={portfolio.all}
            hidden={hidden}
            edit={actions.edit}
            remove={actions.remove}
          />
        </div>
      )}
      {editor && (
        <div className={ui.dialogPage}>
          <TradeEditor editor={editor} state={state} {...saveState} />
        </div>
      )}
    </Modal>
  );
}
