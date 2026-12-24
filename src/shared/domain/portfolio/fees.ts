import type { TradeKind } from './types';

const PRICE_SCALE = 10_000;
const CENTS_PER_YUAN = 100;
const MIN_COMMISSION_CENTS = 500n;
const RATE_SCALE = 1_000_000n;
const COMMISSION_PPM = 250n;
const STAMP_DUTY_PPM = 500n;
const TRANSFER_PPM = 10n;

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
