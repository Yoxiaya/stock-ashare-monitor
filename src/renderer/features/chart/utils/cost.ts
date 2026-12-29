import { applyTradeCost, type CostBasis, type Trade } from '@/shared/positions';
import { rate } from '@/shared/domain/portfolio/money';

export function currentCost(trades: Trade[] | undefined) {
  if (!trades?.length) return null;
  const { quantity, cost } = trades.reduce<CostBasis>(applyTradeCost, { quantity: 0, cost: 0 });
  return quantity > 0 ? cost / quantity : null;
}

export function compareCost(cost: number | null, price: number | null | undefined) {
  if (cost == null || price == null || !Number.isFinite(price) || price <= 0) return null;
  const delta = price - cost;
  return { delta, pct: rate(delta, cost) };
}
