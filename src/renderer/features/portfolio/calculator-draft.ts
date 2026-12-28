import { defaultLot } from '@/shared/domain/portfolio/cost-plan';
import type { Mode } from '@/shared/domain/market';
import type { Trade } from '@/shared/domain/portfolio/types';
import { needsFee } from '@/shared/domain/portfolio/round-trip';

export type Side = 'buy' | 'sell';
type Entry = number | null;
export type CalculatorTab = '加减仓' | '做 T' | '成本反推';
export interface PositionDraft {
  held: Entry;
  average: Entry;
  price: Entry;
  count: Entry;
  step: Entry;
  target: Entry;
  budget: Entry;
  fee: Entry;
  action: Side;
  method: '反推数量' | '反推价格' | '按资金';
}

export function positionDraft(): PositionDraft {
  return {
    held: null,
    average: null,
    price: null,
    count: null,
    step: defaultLot,
    target: null,
    budget: null,
    fee: null,
    action: 'buy',
    method: '反推数量',
  };
}

function readPosition(value: unknown): PositionDraft {
  const initial = positionDraft();
  if (!value || typeof value !== 'object') return initial;
  const data = value as Record<string, unknown>;
  return {
    held: readAmount(data.held),
    average: readAmount(data.average),
    price: readAmount(data.price),
    count: readAmount(data.count),
    step: readAmount(data.step) ?? defaultLot,
    target: readAmount(data.target),
    budget: readAmount(data.budget),
    fee: readAmount(data.fee),
    action: data.action === 'sell' ? 'sell' : 'buy',
    method: data.method === '反推价格' || data.method === '按资金' ? data.method : initial.method,
  };
}

export interface CalculatorDraft {
  tab: CalculatorTab;
  position: PositionDraft;
  first: Side;
  isTarget: boolean;
  isFund: boolean;
  quantity: Entry;
  target: Entry;
  buy: { price: Entry; override: Entry };
  sell: { price: Entry; override: Entry };
}

export function newDraft(isFund = false, trade?: Trade): CalculatorDraft {
  const leg = (kind: Side) => {
    const source = trade?.kind === kind ? trade : undefined;
    const override = source && !needsFee(source) && source.feeSource !== 'estimated' ? source.fee : null;
    return { price: source?.price ?? null, override };
  };
  return {
    tab: '做 T',
    position: positionDraft(),
    first: trade?.kind === 'sell' ? 'sell' : 'buy',
    quantity: trade?.quantity ?? null,
    isTarget: !!trade,
    isFund,
    target: 0,
    buy: leg('buy'),
    sell: leg('sell'),
  };
}

function readAmount(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function readLeg(value: unknown) {
  if (!value || typeof value !== 'object') return { price: null, override: null };
  return {
    price: 'price' in value ? readAmount(value.price) : null,
    override: 'override' in value ? readAmount(value.override) : null,
  };
}

export function draftKey(mode: Mode, tab: CalculatorTab) {
  return 'tool-draft-v1-' + mode + '-' + tab;
}

export function loadCalculator(mode: Mode, tab: CalculatorTab) {
  try {
    // 旧版共用一份草稿，新入口首次使用时读取旧值，此后分开保存。
    const raw =
      localStorage.getItem(draftKey(mode, tab)) ?? localStorage.getItem('round-trip-draft-v1-' + mode);
    if (!raw) return { draft: newDraft(), warning: '' };
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !('buy' in data && 'sell' in data))
      throw new Error('计算器草稿格式无效');
    const draft: CalculatorDraft = {
      tab: 'tab' in data && (data.tab === '加减仓' || data.tab === '成本反推') ? data.tab : '做 T',
      position: readPosition('position' in data ? data.position : null),
      first: 'first' in data && data.first === 'sell' ? 'sell' : 'buy',
      isTarget: 'isTarget' in data && data.isTarget === true,
      isFund: 'isFund' in data && data.isFund === true,
      target: 'target' in data ? readAmount(data.target) : 0,
      quantity: 'quantity' in data ? readAmount(data.quantity) : null,
      buy: readLeg(data.buy),
      sell: readLeg(data.sell),
    };
    return { draft, warning: '' };
  } catch {
    return { draft: newDraft(), warning: '无法读取上次试算，请重新输入。' };
  }
}
