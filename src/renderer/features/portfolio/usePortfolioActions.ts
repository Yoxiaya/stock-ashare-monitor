import { useState } from 'react';
import { type ViewState } from '@/shared/domain';
import { type PositionBook, type PositionPrefs, type Trade } from '@/shared/positions';
import { act, selectStock, show } from '@/renderer/store/store';
import type { CalculatorTab } from './calculator-draft';
import { type Editor } from './portfolio-model';

export function usePortfolioActions(state: ViewState, initialFees = false) {
  const setPrefs = (prefs: PositionPrefs) => void act({ type: 'position-prefs', mode: state.mode, prefs });
  const [editor, setEditor] = useState<Editor>();
  const [feesOpen, setFeesOpen] = useState(initialFees);
  const [tool, setTool] = useState<{ tab: CalculatorTab; symbol: string }>();
  const [history, setHistory] = useState<string>();
  const [review, setReview] = useState<{ symbol: string; tab: '持仓周期' | '成本变化' }>();
  function remove(book: PositionBook) {
    setHistory(undefined);
    show({
      kind: 'confirm',
      title: '删除持仓和流水',
      description: '删除 ' + book.symbol + ' 的全部持仓和交易记录？可在数据管理撤销，下一次修改流水后失效。',
      command: { type: 'position', action: 'delete', mode: state.mode, symbol: book.symbol },
    });
  }
  const edit = (book: PositionBook, trade: Trade, timeMode?: Editor['timeMode']) => {
    setEditor({ book, trade, kind: trade.kind, timeMode });
  };

  return {
    review,
    setReview,
    tool,
    setTool,
    feesOpen,
    setFeesOpen,
    setPrefs,
    editor,
    setEditor,
    history,
    setHistory,
    edit,
    remove,
    openStock: (symbol: string) => selectStock(state, symbol, 'positions'),
    togglePrivacy: () =>
      void act({ type: 'position-privacy', mode: state.mode, hidden: !state.hidePositions }),
  };
}
export type PortfolioActions = ReturnType<typeof usePortfolioActions>;
