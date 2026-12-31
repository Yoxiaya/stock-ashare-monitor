import { buySearchBounds, estimateTradeFee } from './fees';
import { applyTradeCost, type CostBasis } from './valuation';
import { money } from './money';

const MAX_QUANTITY = 1_000_000_000;
const MAX_PRICE = 1_000_000;
const PRICE_UNITS = 10_000;
const COMPARISON_ROWS = 5;
export const defaultLot = 100;

export type Basis = CostBasis & { isFund: boolean };
export type CostRequest =
  | { mode: 'quantity'; price: number; target: number; step: number }
  | { mode: 'price'; quantity: number; target: number }
  | { mode: 'budget'; price: number; budget: number; step: number };

function units(value: number) {
  return BigInt(Math.round(value * PRICE_UNITS));
}

function assertSize(quantity: number, available: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > available)
    throw new Error('请核对股数或数量步长，交易后持仓不能超过十亿股。');
}

function checkPrice(price: number, isFund: boolean) {
  const scale = isFund ? 1000 : 100;
  const ticks = price * scale;
  if (!(price >= 1 / scale && price <= MAX_PRICE) || Math.abs(ticks - Math.round(ticks)) > 1e-6)
    throw new Error(isFund ? 'ETF 买入价按 0.001 元一档。' : '股票买入价按 0.01 元一档。');
}

export function projectPosition(
  basis: Basis,
  kind: 'buy' | 'sell',
  quantity: number,
  price: number,
  override?: number | null,
) {
  if (kind === 'sell' && quantity > basis.quantity) throw new Error('减仓数量超过当前持仓。');
  assertSize(quantity, kind === 'buy' ? MAX_QUANTITY - basis.quantity : basis.quantity);
  const fee = override ?? estimateTradeFee({ kind, quantity, price, isFund: basis.isFund });
  if (fee == null || fee < 0 || !Number.isFinite(fee) || !(price > 0 && price <= MAX_PRICE))
    throw new Error('请核对价格和费用。');
  const after = applyTradeCost(basis, { kind, quantity, price, fee });
  return { price, quantity, fee, after, cash: after.cash };
}

function buyCost(isFund: boolean, price: number, quantity: number) {
  const fee = estimateTradeFee({ kind: 'buy', isFund, price, quantity });
  if (fee == null) throw new Error('无法估算买入费用。');
  return units(price) * BigInt(quantity) + units(fee);
}

function largestAffordable(limit: number, fits: (count: number) => boolean) {
  let low = 0;
  let high = limit;
  while (low < high) {
    const count = Math.ceil((low + high) / 2);
    if (fits(count)) low = count;
    else high = count - 1;
  }
  return low;
}

export function affordableShares(basis: Basis, price: number, budget: number, fee: number | null) {
  if (!(price > 0 && price <= MAX_PRICE && budget > 0)) return 0;
  const limit = Math.floor((MAX_QUANTITY - basis.quantity) / defaultLot);
  return (
    defaultLot *
    largestAffordable(
      limit,
      lots => projectPosition(basis, 'buy', lots * defaultLot, price, fee).cash <= budget,
    )
  );
}

function minimumQuantity(basis: Basis, request: Extract<CostRequest, { mode: 'quantity' }>) {
  const { target, price, step } = request;
  const gap = units(basis.cost) - units(target) * BigInt(basis.quantity);
  const margin = units(target) - units(price);
  if (margin <= 0n) throw new Error('买入价须低于目标成本。');
  const bounds = buySearchBounds(basis.isFund, units(price), margin, gap);
  const limit = Math.min(MAX_QUANTITY - basis.quantity, bounds.upper + (bounds.period ?? 0) * step);
  const unreachable = '含费后无法在持仓上限内达到目标。';
  const lower = Math.floor(bounds.lower / step);
  let quantity = Math.max(1, lower) * step;
  // 数量增加时买入费用不会降低。按当前缺口跳到下一档可能达标的数量，避免在分项进位时跳过最小解。
  const gain = margin * BigInt(step);
  while (quantity <= limit) {
    const deficit = gap + buyCost(basis.isFund, price, quantity) - units(target) * BigInt(quantity);
    if (deficit <= 0n) return quantity;
    quantity += Number((deficit + gain - 1n) / gain) * step;
  }
  throw new Error(unreachable);
}

export function planCost(basis: Basis, request: CostRequest) {
  assertSize(basis.quantity, MAX_QUANTITY);
  if (!Number.isFinite(basis.cost)) throw new Error('请核对持仓成本。');
  const { isFund, quantity, cost } = basis;
  const available = MAX_QUANTITY - quantity;
  if (request.mode !== 'budget') {
    if (!(request.target > 0 && request.target <= MAX_PRICE)) throw new Error('请填写有效目标成本。');
    if (units(cost) <= units(request.target) * BigInt(quantity)) throw new Error('已达到目标，无需加仓。');
  }
  if (request.mode === 'price') {
    const count = request.quantity;
    assertSize(count, available);
    const budget = units(request.target) * BigInt(quantity + count) - units(cost);
    const scale = isFund ? 1000 : 100;
    const tick = largestAffordable(
      Math.ceil(request.target * scale),
      n => buyCost(isFund, n / scale, count) <= budget,
    );
    if (!tick) throw new Error('按此数量即使以最低报价买入也无法达标。');
    return projectPosition(basis, 'buy', count, tick / scale);
  }
  checkPrice(request.price, isFund);
  assertSize(request.step, available);
  if (request.mode === 'quantity')
    return projectPosition(basis, 'buy', minimumQuantity(basis, request), request.price);
  const { budget, price, step } = request;
  if (!Number.isFinite(budget) || budget <= 0) throw new Error('请填写有效的可用资金。');
  const count = largestAffordable(
    Math.floor(available / step),
    n => buyCost(isFund, price, n * step) <= units(budget),
  );
  if (!count) throw new Error('资金不足以买入一个步长（含费用）。');
  const result = projectPosition(basis, 'buy', count * step, price);
  return { ...result, remaining: money(budget - result.cash) };
}

export function compareLots(basis: Basis, price: number, step: number) {
  checkPrice(price, basis.isFund);
  assertSize(step, MAX_QUANTITY - basis.quantity);
  const length = Math.min(COMPARISON_ROWS, Math.floor((MAX_QUANTITY - basis.quantity) / step));
  return Array.from({ length }, (_, index) => projectPosition(basis, 'buy', (index + 1) * step, price));
}

export function recovery(basis: Basis, reference: number) {
  const { quantity, cost, isFund } = basis;
  const scale = isFund ? 1000 : 100;
  let tick = Math.max(1, Math.ceil((cost * scale) / quantity));
  while (tick <= MAX_PRICE * scale) {
    const price = tick / scale;
    const fee = estimateTradeFee({ kind: 'sell', price, quantity, isFund });
    if (fee == null) throw new Error('无法计算清仓费用。');
    const required = units(cost) + units(fee);
    const perTick = BigInt(quantity * (PRICE_UNITS / scale));
    if (BigInt(tick) * perTick >= required)
      return {
        price,
        floating: money(quantity * reference - cost),
        rise: Math.max(0, (price / reference - 1) * 100),
      };
    tick = Number((required + perTick - 1n) / perTick);
  }
  throw new Error('清仓保本价超出试算范围。');
}
