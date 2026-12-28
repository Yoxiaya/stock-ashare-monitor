import { InputNumber, Segmented } from 'antd';
import { amount } from '@/renderer/format';
import { quantityOf } from '@/shared/domain/portfolio/trade';
import { RoundTripResult } from './RoundTripResult';
import { QuoteReference, TargetInput, TargetPrice, type MarketProps } from './TargetPrice';
import type { Leg, CalculatorForm } from './useCalculatorForm';
import ui from './trade.module.css';

function LegFields({ leg, reference }: { leg: Leg; reference?: number | null }) {
  const label = leg.kind === 'buy' ? '买入' : '卖出';
  return (
    <div className={ui.leg}>
      <div className={ui.priceField}>
        <div>
          <label htmlFor={'round-' + leg.kind}>{label}价</label>
          {reference !== undefined && (
            <button
              type="button"
              aria-label={label + '价使用现价'}
              disabled={reference == null}
              onClick={() => reference != null && leg.setPrice(reference)}
            >
              现价
            </button>
          )}
        </div>
        <InputNumber
          id={'round-' + leg.kind}
          controls={false}
          min={0.0001}
          precision={4}
          placeholder="每股价格"
          value={leg.price}
          onChange={leg.setPrice}
        />
      </div>
      <label>
        {label}费 · {leg.override == null ? '预估' : '手填'}
        <InputNumber
          controls={false}
          min={0}
          precision={2}
          placeholder={leg.estimate == null ? '自动估算' : amount(leg.estimate)}
          value={leg.override}
          onChange={leg.setOverride}
        />
      </label>
    </div>
  );
}

function TargetPanel({ form, market }: { form: CalculatorForm; market: MarketProps }) {
  const { quantity, first, book, trade, target, setTarget } = form;
  const { price, fee } = form.legs[0];
  const limit = trade?.quantity ?? (book ? quantityOf(book) : undefined);
  const instrument = book ? { symbol: book.symbol } : { isFund: form.isFund };
  return (
    <>
      <TargetInput value={target} onChange={setTarget} />
      {quantity && limit != null && quantity > limit ? (
        <small role="alert">做 T 数量不能超过{trade ? '原流水数量' : '当前持仓'}。</small>
      ) : quantity && price && fee != null && target != null ? (
        <TargetPrice {...market} plan={{ ...instrument, first, quantity, price, fee, target }} />
      ) : (
        <>
          <small>填写首笔价格和股数，目标填 0 即可反推保本价。</small>
          {book && <QuoteReference {...market} />}
        </>
      )}
    </>
  );
}

function PlanFields({ form }: { form: CalculatorForm }) {
  const { first, setFirst, quantity, setQuantity, isTarget, setIsTarget } = form;
  return (
    <>
      <Segmented
        block
        options={['盈亏试算', '保本价']}
        value={isTarget ? '保本价' : '盈亏试算'}
        onChange={value => setIsTarget(value === '保本价')}
      />
      <Segmented
        block
        options={[
          { label: '先买后卖', value: 'buy' },
          { label: '先卖后买', value: 'sell' },
        ]}
        value={first}
        onChange={value => setFirst(value === 'sell' ? 'sell' : 'buy')}
      />
      <label>
        做 T 数量（股）
        <InputNumber
          id="round-quantity"
          controls={false}
          min={1}
          precision={0}
          placeholder="买卖相同股数"
          value={quantity}
          onChange={setQuantity}
        />
      </label>
    </>
  );
}

export function RoundTripPreview({ form, market }: { form: CalculatorForm; market: MarketProps }) {
  const { book, legs, isTarget } = form;
  const reference = book ? (market.quote?.price ?? null) : undefined;
  return (
    <>
      <PlanFields form={form} />
      <LegFields reference={reference} key={legs[0].kind} leg={legs[0]} />
      {isTarget ? (
        <TargetPanel form={form} market={market} />
      ) : (
        <>
          <LegFields reference={reference} key={legs[1].kind} leg={legs[1]} />
          <RoundTripResult {...form} />
          {book && <QuoteReference {...market} />}
        </>
      )}
      <small>
        仅试算，不记流水。{book && '请核对可卖股数。'}
        {isTarget && '第二笔费用自动估算。'}
      </small>
    </>
  );
}
