import { amount, holdingPrice, signedAmount, trend } from '@/renderer/format';
import { previewRoundTrip } from '@/shared/domain/portfolio/preview';
import { evaluateExit } from '@/shared/domain/portfolio/target-price';
import type { CalculatorForm } from './useCalculatorForm';
import ui from './trade.module.css';

export function RoundTripResult({ book, first, quantity, buy, sell, trade, isFund }: CalculatorForm) {
  if (!quantity || !buy.price || !sell.price || buy.fee == null || sell.fee == null)
    return <small>填写股数和买卖价即可试算，费用可手填，清空恢复预估。</small>;
  let result;
  try {
    // 历史流水已计入持仓，仅配对两笔，不把首笔重复记入成本。
    if (!book || trade) {
      const buyFirst = first === 'buy';
      result = evaluateExit(
        {
          isFund,
          quantity,
          first,
          target: 0,
          price: buyFirst ? buy.price : sell.price,
          fee: buyFirst ? buy.fee : sell.fee,
        },
        buyFirst ? sell.price : buy.price,
        buyFirst ? sell.fee : buy.fee,
      );
    } else
      result = previewRoundTrip(
        book,
        {
          first,
          quantity,
          buyPrice: buy.price,
          sellPrice: sell.price,
          buyFee: buy.fee,
          sellFee: sell.fee,
        },
        Date.now(),
      );
  } catch (error) {
    return <small role="alert">{error instanceof Error ? error.message : '请核对试算参数。'}</small>;
  }
  return <ProfitResult result={result} />;
}

type Result = ReturnType<typeof evaluateExit> | ReturnType<typeof previewRoundTrip>;

function ProfitResult({ result }: { result: Result }) {
  const { gross, fees, net } = result;
  return (
    <div className={ui.preview} aria-live="polite">
      <div>
        做 T 净盈亏 <strong className={trend(net)}>{signedAmount(net)} 元</strong>
      </div>
      <div>
        价差收益 <span>{signedAmount(gross)} 元</span>
      </div>
      <div>
        双边费用 <span>{amount(fees)} 元</span>
      </div>
      {'before' in result && (
        <div>
          成本价{' '}
          <b>
            {holdingPrice(result.before.average)} → {holdingPrice(result.after.average)}
          </b>
        </div>
      )}
      {'isReopened' in result && result.isReopened && <small>先清仓再买回，成本按新仓计算。</small>}
    </div>
  );
}
