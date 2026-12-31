import { chinaClock, type Mode } from '../market';
import type { PositionBook, Trade } from './types';
import { money, rate } from './money';

export const cashKinds = ['入金', '出金', '余额校准', '现金分红', '利息收入', '其他费用'] as const;
type CashKind = (typeof cashKinds)[number];
export interface CashEntry {
  id: string;
  kind: CashKind;
  amount: number;
  at: number;
  note: string;
}
export interface AssetMark {
  day: string;
  at: number;
  prices: Record<string, number>;
}
export interface FundsAccount {
  initializedAt: number;
  initialCash: number;
  initialMarket: number;
  priorNet?: number;
  baselineIds: string[];
  entries: CashEntry[];
  marks: AssetMark[];
}
export type FundsAction =
  | { action: 'start'; cash: number; priorNet?: number }
  | { action: 'add'; kind: CashKind; amount: number; note: string }
  | { action: 'remove'; id: string };
export type FundsCommand = { type: 'funds'; mode: Mode } & FundsAction;
export interface Movement {
  id: string;
  at: number;
  label: string;
  cash: number;
  capital: number;
  note: string;
  manual: boolean;
}
function cashMovement(entry: CashEntry): Movement {
  const { id, at, kind, amount, note } = entry;
  const cash = kind === '出金' || kind === '其他费用' ? -amount : amount;
  const capital = kind === '入金' || kind === '出金' || kind === '余额校准' ? cash : 0;
  return { id, at, label: kind, cash, capital, note, manual: true };
}
function tradeMovement(account: FundsAccount, book: PositionBook, trade: Trade): Movement {
  const { kind, price, quantity, fee, id } = trade;
  const gross = money(price * quantity);
  const label = { buy: '买入', sell: '卖出', opening: '持仓转入' }[kind];
  const cash = kind === 'opening' ? 0 : money((kind === 'sell' ? gross : -gross) - fee);
  const feeNote = trade.feePending
    ? '费用待补'
    : (trade.feeSource === 'estimated' ? '预估费 ' : '费用 ') + fee.toFixed(2);
  return {
    id,
    label: label + ' ' + (book.name || book.symbol),
    cash,
    capital: kind === 'opening' ? gross : 0,
    at: Math.max(account.initializedAt, trade.at),
    manual: false,
    note: quantity + ' 股 · ' + (kind === 'opening' ? '按成本计入本金 ' + gross.toFixed(2) : feeNote),
  };
}
export function cashLedger(account: FundsAccount, books: PositionBook[]) {
  // 初始化前的成交即使在同一天、后来补费或修改时间，也已包含在期初现金中。
  const baseline = new Set(account.baselineIds);
  const trades = books.flatMap(book =>
    book.trades.filter(trade => !baseline.has(trade.id)).map(trade => tradeMovement(account, book, trade)),
  );
  const entries = [...account.entries.map(cashMovement), ...trades].toSorted(
    (left, right) => left.at - right.at,
  );
  let balance = account.initialCash;
  return entries.map(entry => {
    balance = money(balance + entry.cash);
    return { ...entry, balance, day: chinaClock(entry.at).date };
  });
}
export function fundsSummary(account: FundsAccount, books: PositionBook[], market: number | null) {
  const ledger = cashLedger(account, books);
  const cash = ledger.at(-1)?.balance ?? account.initialCash;
  const initial = money(account.initialCash + account.initialMarket);
  const net = money(ledger.reduce((sum, entry) => sum + entry.capital, account.priorNet ?? initial));
  const total = market === null ? null : money(market + cash);
  return {
    ledger,
    initial,
    cash,
    net,
    total,
    market,
    weight: total === null ? null : rate(market, total),
    profit: total === null ? null : money(total - net),
  };
}
export type FundsSummary = ReturnType<typeof fundsSummary>;
export function startFunds(
  input: Extract<FundsAction, { action: 'start' }>,
  books: PositionBook[],
  market: number | null,
  now: number,
): FundsAccount {
  if (market === null) throw new Error('请等待全部持仓报价到齐。');
  return {
    initializedAt: now,
    initialCash: input.cash,
    priorNet: input.priorNet,
    initialMarket: market,
    baselineIds: books.flatMap(book => book.trades.map(trade => trade.id)),
    entries: [],
    marks: [],
  };
}
export function changeCash(
  account: FundsAccount,
  input: Exclude<FundsAction, { action: 'start' }>,
  books: PositionBook[],
  id: string,
  at: number,
): FundsAccount {
  if (input.action === 'remove') {
    const entries = account.entries.filter(entry => entry.id !== input.id);
    if (entries.length === account.entries.length) throw new Error('该资金记录已不存在。');
    return { ...account, entries };
  }
  if (at < account.initializedAt) throw new Error('系统时间早于初始化时间，请检查时钟。');
  const { kind, note } = input;
  const correction = kind === '余额校准';
  const amount = correction ? money(input.amount - fundsSummary(account, books, null).cash) : input.amount;
  if (!amount) throw new Error('余额一致，无需校准。');
  const entry = { id, kind, note, amount, at };
  return { ...account, entries: [...account.entries, entry] };
}
