import type { TradeKind } from './types';

const PRICE_SCALE = 10_000;
const CENTS_PER_YUAN = 100;
const MIN_COMMISSION_CENTS = 500n;
const RATE_SCALE = 1_000_000n;
const COMMISSION_PPM = 250n;
const STAMP_DUTY_PPM = 500n;
const TRANSFER_PPM = 10n;

function roundingPeriod(price: bigint, period: bigint) {
  let dividend = period;
  let divisor = price;
  while (divisor > 0n) {
    const remainder = dividend % divisor;
    dividend = divisor;
    divisor = remainder;
  }
  return period / dividend;
}

// 两项费用各自四舍五入。用最大舍入优惠求保守下界，不跳过可能达标的数量。
export function buySearchBounds(isFund: boolean, price: bigint, margin: bigint, gap: bigint) {
  const rate = COMMISSION_PPM + (isFund ? 0n : TRANSFER_PPM);
  const cent = BigInt(PRICE_SCALE / CENTS_PER_YUAN);
  const rounding = isFund ? cent / 2n : cent;
  const room = margin * RATE_SCALE - price * rate;
  const shortfall = (gap - rounding) * RATE_SCALE;
  if (room > 0n) return { lower: Number(shortfall / room), upper: Infinity };
  if (shortfall > 0n) return { lower: 1, upper: 0 };
  if (room < 0n) return { lower: 1, upper: Number(shortfall / room) };
  // 价差与比例费用恰好抵消时，跨过最低佣金后，舍入误差以整分为周期重复。
  const proportionalStart = (MIN_COMMISSION_CENTS * cent * RATE_SCALE) / (price * COMMISSION_PPM);
  const period = (cent * RATE_SCALE) / (isFund ? COMMISSION_PPM : TRANSFER_PPM);
  return { lower: 1, upper: Number(proportionalStart), period: Number(roundingPeriod(price, period)) };
}

interface FeeRequest {
  kind: TradeKind;
  isFund: boolean;
  price: number | null;
  quantity: number | null;
}

// 成交价最多四位小数。先转成整数计算，避免半分边界受浮点误差影响。
function roundFeeCents(turnover: bigint, rate: bigint) {
  const denominator = BigInt(PRICE_SCALE / CENTS_PER_YUAN) * RATE_SCALE;
  return (turnover * rate + denominator / 2n) / denominator;
}

export function calculateTradeFees({ kind, isFund, price, quantity }: FeeRequest) {
  if (kind === 'opening' || !price || price <= 0 || !Number.isSafeInteger(Math.round(price * PRICE_SCALE)))
    return null;
  if (!quantity || quantity <= 0 || !Number.isSafeInteger(quantity)) return null;
  const turnover = BigInt(Math.round(price * PRICE_SCALE)) * BigInt(quantity);
  const commission = roundFeeCents(turnover, COMMISSION_PPM);
  const commissionCents = commission < MIN_COMMISSION_CENTS ? MIN_COMMISSION_CENTS : commission;
  const stampCents = !isFund && kind === 'sell' ? roundFeeCents(turnover, STAMP_DUTY_PPM) : 0n;
  const transferCents = isFund ? 0n : roundFeeCents(turnover, TRANSFER_PPM);
  return {
    total: Number(commissionCents + stampCents + transferCents) / CENTS_PER_YUAN,
    breakdown: {
      commission: Number(commissionCents) / CENTS_PER_YUAN,
      stampDuty: Number(stampCents) / CENTS_PER_YUAN,
      transfer: Number(transferCents) / CENTS_PER_YUAN,
    },
  };
}

export function estimateTradeFee(request: FeeRequest) {
  return calculateTradeFees(request)?.total ?? null;
}
