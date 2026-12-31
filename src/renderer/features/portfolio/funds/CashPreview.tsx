import type { FundsSummary } from '@/shared/domain/portfolio/funds';
import { affordableShares, type Basis, projectPosition } from '@/shared/domain/portfolio/cost-plan';
import { findTargetPrice } from '@/shared/domain/portfolio/target-price';
import { money } from '@/shared/domain/portfolio/money';
import { amount, int } from '@/renderer/format';
import type { CalculatorForm } from '../useCalculatorForm';
import css from './funds.module.css';

export function Shortfall({ cash, required }: { cash: number; required: number }) {
  const remaining = money(cash - required);
  return (
    <small role={remaining < 0 ? 'alert' : undefined}>
      {remaining < 0 ? '资金缺口 ' : '剩余可用 '}
      {amount(Math.abs(remaining))} 元
    </small>
  );
}
interface PreviewProps {
  form: CalculatorForm;
  funds: FundsSummary;
}
export function RoundCash({ form, funds }: PreviewProps) {
  const { buy, sell, first, quantity, target, isTarget, isFund } = form;
  if (!quantity || form.trade) return null;
  let purchase = buy;
  if (first === 'sell' && isTarget) {
    if (!sell.price || sell.fee === null || target === null) return null;
    try {
      const exit = findTargetPrice({ first, quantity, target, price: sell.price, fee: sell.fee, isFund });
      purchase = { ...buy, price: exit.price, fee: exit.fee };
    } catch (error) {
      return <small>{error instanceof Error ? error.message : '无法估算买回资金'}</small>;
    }
  }
  if (!purchase.price || purchase.fee == null) return null;
  if (first === 'sell' && (!sell.price || sell.fee == null)) return null;
  const proceeds = first === 'sell' ? money(sell.price! * quantity) - sell.fee! : 0;
  const required = money(Math.max(0, money(purchase.price * quantity) + purchase.fee - proceeds));
  return (
    <div>
      需备资金 {amount(required)} 元{' '}
      {funds.cash < required && <Shortfall cash={funds.cash} required={required} />}
    </div>
  );
}
function Allocation({ form, basis, funds }: { basis: Basis } & PreviewProps) {
  const { price, fee } = form.position;
  if (!price || price > 1000000) return null;
  const shares = (divisor: number) => affordableShares(basis, price, funds.cash / divisor, fee);
  return (
    <>
      <small>
        可用 {amount(funds.cash)} · 最多 {int.format(shares(1))} 股（含费）
      </small>
      <div className={css.buttons}>
        {[4, 3, 2, 1].map(divisor => (
          <button
            key={divisor}
            type="button"
            disabled={!shares(divisor)}
            onClick={() => form.updatePosition({ count: shares(divisor) })}
          >
            {divisor === 1 ? '全部' : '1/' + divisor}
          </button>
        ))}
      </div>
    </>
  );
}
export function PositionCash({
  basis,
  form,
  funds,
  reference,
}: { basis: Basis; reference?: number } & PreviewProps) {
  const { price, count, fee, action } = form.position;
  const allocation = action === 'buy' ? <Allocation {...{ form, basis, funds }} /> : null;
  if (!price || !count) return allocation;
  let result;
  try {
    result = projectPosition(basis, action, count, price, fee);
  } catch (error) {
    return <small>{error instanceof Error ? error.message : '无法估算资金'}</small>;
  }
  const required = action === 'buy' ? result.cash : -result.cash;
  const stock = result.after.quantity * price;
  const market =
    form.book && reference && funds.market !== null
      ? funds.market - basis.quantity * reference + stock
      : null;
  const total = market === null ? null : market + funds.cash - required;
  return (
    <>
      {allocation}
      <Shortfall cash={funds.cash} required={required} />
      {total !== null && total > 0 && market !== null && (
        <small>
          按成交价估算 · 总仓位 {((100 * market) / total).toFixed(1)}% · 个股{' '}
          {((100 * stock) / total).toFixed(1)}%
        </small>
      )}
    </>
  );
}
