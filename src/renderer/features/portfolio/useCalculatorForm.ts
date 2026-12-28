import { useState } from 'react';
import { isExchangeFund, type Mode } from '@/shared/domain/market';
import { estimateTradeFee } from '@/shared/domain/portfolio/fees';
import type { PositionBook, Trade } from '@/shared/domain/portfolio/types';
import {
  draftKey,
  loadCalculator,
  newDraft,
  type CalculatorDraft,
  type PositionDraft,
  type CalculatorTab,
  type Side,
} from './calculator-draft';

function makeLeg(kind: Side, draft: CalculatorDraft, update: (patch: Partial<CalculatorDraft>) => void) {
  const { price, override } = draft[kind];
  const estimate = estimateTradeFee({ kind, quantity: draft.quantity, price, isFund: draft.isFund });
  return {
    kind,
    price,
    override,
    estimate,
    fee: override ?? estimate,
    setPrice: (value: number | null) => update({ [kind]: { price: value, override } }),
    setOverride: (value: number | null) => update({ [kind]: { price, override: value } }),
  };
}

export type CalculatorSeed = Pick<PositionDraft, 'price' | 'count'>;

function initialForm(
  mode: Mode,
  tab: CalculatorTab,
  book?: PositionBook,
  trade?: Trade,
  seed?: CalculatorSeed,
) {
  if (!book) return loadCalculator(mode, tab);
  const draft = newDraft(isExchangeFund(book.symbol), trade);
  if (!seed) return { draft, warning: '' };
  const position: PositionDraft = {
    ...draft.position,
    ...seed,
    method: seed.count ? '反推价格' : '反推数量',
  };
  return { draft: { ...draft, position, tab: '成本反推' as const }, warning: '' };
}

export function useCalculatorForm(
  mode: Mode,
  tab: CalculatorTab,
  book?: PositionBook,
  trade?: Trade,
  seed?: CalculatorSeed,
) {
  const [{ draft, warning }, setState] = useState(() => {
    const initial = initialForm(mode, tab, book, trade, seed);
    return { ...initial, draft: { ...initial.draft, tab } };
  });

  function commit(next: CalculatorDraft) {
    let message = '';
    if (!book) {
      try {
        localStorage.setItem(draftKey(mode, tab), JSON.stringify(next));
      } catch {
        message = '无法保存草稿，本次仍可试算。';
      }
    }
    setState({ draft: next, warning: message });
  }

  const update = (patch: Partial<CalculatorDraft>) => commit({ ...draft, ...patch });
  const buy = makeLeg('buy', draft, update);
  const sell = makeLeg('sell', draft, update);
  return {
    ...draft,
    book,
    trade,
    warning,
    buy,
    sell,
    legs: draft.first === 'buy' ? [buy, sell] : [sell, buy],
    setTab: (tab: CalculatorTab) => update({ tab }),
    updatePosition: (patch: Partial<PositionDraft>, tab = draft.tab) =>
      update({ tab, position: { ...draft.position, ...patch } }),
    setFirst: (first: Side) => update({ first }),
    setTarget: (target: number | null) => update({ target }),
    setIsTarget: (isTarget: boolean) => update({ isTarget }),
    setQuantity: (quantity: number | null) => update({ quantity }),
    setFund: (isFund: boolean) =>
      update({
        isFund,
        position: { ...draft.position, fee: null },
        buy: { ...draft.buy, override: null },
        sell: { ...draft.sell, override: null },
      }),
    reset: () => commit({ ...newDraft(), tab }),
  };
}

export type CalculatorForm = ReturnType<typeof useCalculatorForm>;
export type Leg = ReturnType<typeof makeLeg>;
