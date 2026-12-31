import { usePortfolioActions, type PortfolioActions } from './usePortfolioActions';
import { ToolHeader } from './ToolHeader';
import tools from './tools.module.css';

import type { CalculatorSeed } from './useCalculatorForm';
import { Modal } from 'antd';
import { useState } from 'react';
import type { ViewState } from '@/shared/domain';
import ui from '@/renderer/app/shell.module.css';
import { FeeAnalysis } from './fees/FeeAnalysis';
import { useFeeRange } from './fees/FeeRangePicker';
import { TradingCalculator } from './TradingCalculator';
import { TradeEditor } from './TradeEditor';
import { TradeHistory } from './TradeHistory';
import type { Editor, Portfolio } from './portfolio-model';

interface Props {
  state: ViewState;
  portfolio: Portfolio;
  actions: PortfolioActions;
}

function editorTitle(editor: Editor) {
  if (editor.preview === 'calculator') return '做 T 试算';
  if (editor.trade) return '编辑流水';
  if (!editor.book) return '添加持仓';
  return editor.kind === 'sell' ? '减仓' : '加仓';
}

function dialogTitle({ editor, history, feesOpen }: PortfolioActions, back: () => void) {
  if (editor && history)
    return (
      <button className="fee-back" onClick={back}>
        ‹ 交易流水 · {editor.preview ? '做 T 试算' : '编辑'}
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
  const [seed, setSeed] = useState<CalculatorSeed>();
  function back() {
    if (busy) return;
    if (seed) return setSeed(undefined);
    if (editor) return setEditor(undefined);
    if (history) return setHistory(undefined);
    setFeesOpen(false);
  }
  return (
    <Modal
      open
      centered
      width={feesOpen ? 366 : history ? 390 : 324}
      title={
        seed ? (
          <button className="fee-back" onClick={back}>
            ‹ 加仓 · 目标成本反推
          </button>
        ) : (
          dialogTitle(actions, back)
        )
      }
      className={ui.dialog}
      footer={null}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
      onCancel={back}
    >
      <PortfolioLists {...{ state, portfolio, actions, busy, setBusy }} />
      <EditorPages {...{ state, portfolio, actions, seed, setSeed, busy, setBusy }} />
    </Modal>
  );
}

interface PageProps extends Props {
  busy: boolean;
  setBusy: (busy: boolean) => void;
}

function PortfolioLists({ state, portfolio, actions, busy, setBusy }: PageProps) {
  const { editor, history, feesOpen, setHistory, setEditor } = actions;
  const filter = useFeeRange(portfolio.day);
  const hidden = state.hidePositions;
  return (
    <>
      {feesOpen && (
        <div className={ui.dialogPage} hidden={!!history || !!editor}>
          <FeeAnalysis portfolio={portfolio} hidden={hidden} filter={filter} select={setHistory} />
        </div>
      )}
      {history && (
        <div className={ui.dialogPage} hidden={!!editor}>
          <TradeHistory
            undo={state.undo}
            mode={state.mode}
            busy={busy}
            setBusy={setBusy}
            history={history}
            range={feesOpen ? filter.range : undefined}
            all={portfolio.all}
            hidden={hidden}
            edit={actions.edit}
            preview={(book, trade) => setEditor({ book, trade, kind: trade.kind, preview: 'calculator' })}
            remove={actions.remove}
          />
        </div>
      )}
    </>
  );
}

interface EditorProps extends PageProps {
  seed?: CalculatorSeed;
  setSeed: (seed: CalculatorSeed) => void;
}

function EditorPages({ state, portfolio, actions, seed, setSeed, busy, setBusy }: EditorProps) {
  const { editor, setEditor } = actions;
  const saveState = { busy, setBusy, close: () => setEditor(undefined) };
  const hidden = state.hidePositions;
  return (
    <>
      {editor && !editor.preview && (
        <div className={ui.dialogPage} hidden={!!seed}>
          <TradeEditor editor={editor} state={state} {...saveState} openCalculator={setSeed} />
        </div>
      )}
      {editor && (editor.preview || seed) && (
        <div className={ui.dialogPage}>
          {editor.book && hidden ? (
            <p>请先显示持仓数据。</p>
          ) : (
            <TradingCalculator
              funds={portfolio.funds}
              tab={seed ? '成本反推' : '做 T'}
              mode={state.mode}
              book={editor.book}
              trade={editor.trade}
              name={portfolio.all.find(row => row.symbol === editor.book?.symbol)?.name}
              seed={seed}
              connected={state.connection.phase === 'connected'}
              quote={editor.book && state.quotes[editor.book.symbol]}
            />
          )}
        </div>
      )}
    </>
  );
}
export function FeeToolPage({ state, portfolio, back }: Omit<Props, 'actions'> & { back: () => void }) {
  const actions = usePortfolioActions(state, true);
  const [busy, setBusy] = useState(false);
  const [seed, setSeed] = useState<CalculatorSeed>();
  const { history, editor, setHistory, setEditor } = actions;
  const pages = { state, portfolio, actions, busy, setBusy };
  function returnToParent() {
    if (busy) return;
    if (seed) return setSeed(undefined);
    if (editor) return setEditor(undefined);
    setHistory(undefined);
  }
  return (
    <section className={tools.page} aria-label="交易费用统计">
      {history || editor ? dialogTitle(actions, returnToParent) : <ToolHeader tab="费用统计" back={back} />}
      <div className={tools.content}>
        <PortfolioLists {...pages} />
        <EditorPages {...pages} seed={seed} setSeed={setSeed} />
      </div>
    </section>
  );
}
