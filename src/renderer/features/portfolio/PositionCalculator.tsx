import { PositionCash } from './funds/CashPreview';
import type { FundsSummary } from '@/shared/domain/portfolio/funds';
import { BasisFields, PlanInputs, SingleInputs } from './PositionInputs';
import { positionValue } from '@/shared/domain/portfolio/valuation';
import { chinaClock } from '@/shared/domain/market';
import type { Basis } from '@/shared/domain/portfolio/cost-plan';
import { QuoteReference, type MarketProps } from './TargetPrice';
import { CostPlanner } from './CostPlanner';
import { TradePreview } from './TradePreview';
import type { CalculatorForm } from './useCalculatorForm';

function originalBasis(form: CalculatorForm): Basis | null {
  const { book, isFund, position } = form;
  if (book) {
    const { quantity, cost } = positionValue(book, undefined, chinaClock(Date.now()).date);
    return quantity ? { quantity, cost, isFund } : null;
  }
  if (!position.held || position.average == null) return null;
  return { quantity: position.held, cost: position.held * position.average, isFund };
}

export function PositionCalculator({
  form,
  market,
  funds,
}: {
  form: CalculatorForm;
  market: MarketProps;
  funds?: FundsSummary;
}) {
  const basis = originalBasis(form);
  const reference = market.quote?.price;
  const planning = form.tab === '成本反推';
  return (
    <>
      <BasisFields form={form} basis={basis} />
      {planning ? (
        <PlanInputs form={form} reference={reference} />
      ) : (
        <SingleInputs form={form} reference={reference} basis={basis} />
      )}
      {!basis ? (
        <small>需要原持股数和成本价才能试算。</small>
      ) : planning ? (
        <CostPlanner
          cash={funds?.cash}
          basis={basis}
          position={form.position}
          reference={reference}
          select={(price, count) => form.updatePosition({ price, count, action: 'buy', fee: null }, '加减仓')}
        />
      ) : (
        <TradePreview basis={basis} position={form.position} />
      )}
      {funds && basis && !planning && <PositionCash {...{ funds, form, basis, reference }} />}
      {form.book && <QuoteReference {...market} />}
      <small>仅供试算，不会记录流水。</small>
    </>
  );
}
