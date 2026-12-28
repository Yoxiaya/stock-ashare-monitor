import { isExchangeFund } from '../market';
import { estimateTradeFee } from './fees';
import { money } from './money';

const MAX_PRICE = 1_000_000;
const PRICE_SCALE = 10_000;
const CENTS = 100;
const MAX_QUANTITY = 1_000_000_000;

export type TargetPlan = ({ symbol: string } | { isFund: boolean }) & {
  first: 'buy' | 'sell';
  quantity: number;
  price: number;
  fee: number;
  target: number;
};

function isFundPlan(plan: TargetPlan) {
  return 'isFund' in plan ? plan.isFund : isExchangeFund(plan.symbol);
}

function validatePlan({ quantity, price, fee, target }: TargetPlan) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY)
    throw new Error('请填写有效的整数股数。');
  if (!Number.isFinite(price) || price < 1 / PRICE_SCALE || price > MAX_PRICE)
    throw new Error('请核对首笔成交价格。');
  if (!Number.isSafeInteger(Math.round(fee * CENTS)) || fee < 0) throw new Error('请核对首笔费用。');
  if (!Number.isSafeInteger(Math.round(target * CENTS)) || target < 0)
    throw new Error('目标净盈利须为非负金额。');
}

export function evaluateExit(plan: TargetPlan, price: number, override?: number) {
  validatePlan(plan);
  const isBuyFirst = plan.first === 'buy';
  const fee =
    override ??
    estimateTradeFee({
      kind: isBuyFirst ? 'sell' : 'buy',
      isFund: isFundPlan(plan),
      price,
      quantity: plan.quantity,
    });
  if (fee == null || !Number.isFinite(fee) || fee < 0 || !Number.isFinite(price) || price <= 0)
    throw new Error('无法估算第二笔费用。');
  // 首笔可能是四位小数的成交均价。按万分之一元比较，避免不足一分的亏损被判为保本。
  const delta = Math.round(price * PRICE_SCALE) - Math.round(plan.price * PRICE_SCALE);
  const spread = isBuyFirst ? delta : -delta;
  const fees = BigInt(Math.round(plan.fee * CENTS)) + BigInt(Math.round(fee * CENTS));
  const unitsPerCent = BigInt(PRICE_SCALE / CENTS);
  const net = BigInt(spread) * BigInt(plan.quantity) - fees * unitsPerCent;
  return {
    price,
    fee,
    fees: Number(fees) / CENTS,
    gross: money((spread * plan.quantity) / PRICE_SCALE),
    spread: spread / PRICE_SCALE,
    net: money(Number(net) / PRICE_SCALE),
    reached: net >= BigInt(Math.round(plan.target * CENTS)) * unitsPerCent,
  };
}

// 多项费用可能在同一档同时进位，极小股数的卖出净额未必单调。
// 从不计卖出费的最低价开始，逐次补上该档费用，避免跳过更低的可行价。
function minimumSell(plan: TargetPlan, scale: number) {
  const priceUnits = BigInt(Math.round(plan.price * PRICE_SCALE));
  const quantity = BigInt(plan.quantity);
  const tickValue = BigInt(PRICE_SCALE / scale) * quantity;
  const required = BigInt(Math.round(plan.target * CENTS)) + BigInt(Math.round(plan.fee * CENTS));
  let sellFee = 0n;
  while (true) {
    const proceeds = priceUnits * quantity + (required + sellFee) * BigInt(PRICE_SCALE / CENTS);
    const tick = (proceeds + tickValue - 1n) / tickValue;
    if (tick > BigInt(MAX_PRICE * scale)) return null;
    const result = evaluateExit(plan, Number(tick) / scale);
    if (result.reached) return result;
    sellFee = BigInt(Math.round(result.fee * CENTS));
  }
}

function maximumBuy(plan: TargetPlan, scale: number) {
  let low = 1;
  let high = MAX_PRICE * scale;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (evaluateExit(plan, middle / scale).reached) low = middle;
    else high = middle - 1;
  }
  return evaluateExit(plan, low / scale);
}

export function findTargetPrice(plan: TargetPlan) {
  validatePlan(plan);
  const scale = isFundPlan(plan) ? 1000 : 100;
  const result = plan.first === 'buy' ? minimumSell(plan, scale) : maximumBuy(plan, scale);
  if (!result?.reached) throw new Error('有效报价范围内无法达到目标，请调整数量或目标金额。');
  return result;
}
