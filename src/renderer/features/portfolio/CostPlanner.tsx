import { Shortfall } from './funds/CashPreview';
import { amount, holdingPrice, int, percent, signedAmount } from '@/renderer/format';
import {
  compareLots,
  planCost,
  recovery,
  type Basis,
  type CostRequest,
} from '@/shared/domain/portfolio/cost-plan';
import type { PositionDraft } from './calculator-draft';
import ui from './trade.module.css';

type Result = ReturnType<typeof planCost>;
type SelectLot = (price: number, quantity: number) => void;
interface Props {
  cash?: number;
  basis: Basis;
  position: PositionDraft;
  reference?: number;
  select: SelectLot;
}

function requestFor({ price, target, count, budget, step, method }: PositionDraft): CostRequest | null {
  if (method === '反推价格') return count && target ? { mode: 'price', quantity: count, target } : null;
  if (!price || !step) return null;
  if (method === '按资金') return budget ? { mode: 'budget', budget, price, step } : null;
  return target ? { mode: 'quantity', target, price, step } : null;
}

function PlanAnswer({
  price,
  quantity,
  request,
  reference,
}: {
  price: number;
  quantity: number;
  request: CostRequest;
  reference?: number;
}) {
  return request.mode === 'price' ? (
    <>
      <div>
        最高买入价 <b>{holdingPrice(price)}</b>
      </div>
      {reference && (
        <small>
          {reference <= price
            ? '当前报价已在目标价内'
            : '还需下跌 ' +
              holdingPrice(reference - price) +
              ' 元（' +
              ((1 - price / reference) * 100).toFixed(2) +
              '%）'}
        </small>
      )}
    </>
  ) : (
    <div>
      {request.mode === 'budget' ? '最多买入' : '至少买入'} <b>{int.format(quantity)} 股</b>
    </div>
  );
}

function PlanResult({
  basis,
  result,
  request,
  reference,
}: {
  basis: Basis;
  result: Result;
  request: CostRequest;
  reference?: number;
}) {
  const { price, quantity, fee, after, cash } = result;
  const change = after.average - basis.cost / basis.quantity;
  return (
    <div className={ui.preview} aria-live="polite">
      <PlanAnswer price={price} quantity={quantity} request={request} reference={reference} />
      <div>
        含费投入 <span>{amount(cash)} 元</span>
      </div>
      <div>
        买入费用 <span>{amount(fee)} 元</span>
      </div>
      {'remaining' in result && typeof result.remaining === 'number' && (
        <div>
          剩余资金 <span>{amount(result.remaining)} 元</span>
        </div>
      )}
      <div>
        买入后持仓 <span>{int.format(after.quantity)} 股</span>
      </div>
      <div>
        买入后成本 <b>{holdingPrice(after.average)}</b>
      </div>
      <div>
        成本变化{' '}
        <span>
          {change > 0 ? '+' : ''}
          {holdingPrice(change)}
        </span>
      </div>
    </div>
  );
}

function RecoveryTable({ basis, result, reference }: { basis: Basis; result: Result; reference?: number }) {
  const price = reference ?? result.price;
  let before, after;
  try {
    before = recovery(basis, price);
    after = recovery({ ...result.after, isFund: basis.isFund }, price);
  } catch (error) {
    return <small>{error instanceof Error ? error.message : '无法计算清仓保本价。'}</small>;
  }
  return (
    <details className={ui.comparison}>
      <summary>
        回本对比 · 按{reference ? '报价' : '买入价'} {holdingPrice(price)}
      </summary>
      <div>
        <span>项目</span>
        <span>加仓前</span>
        <span>加仓后</span>
      </div>
      <div>
        <span>持有股数</span>
        <span>{int.format(basis.quantity)}</span>
        <span>{int.format(result.after.quantity)}</span>
      </div>
      <div>
        <span>账面成本</span>
        <span>{holdingPrice(basis.cost / basis.quantity)}</span>
        <span>{holdingPrice(result.after.average)}</span>
      </div>
      <div>
        <span>浮动盈亏</span>
        <span>{signedAmount(before.floating)}</span>
        <span>{signedAmount(after.floating)}</span>
      </div>
      <div>
        <span>保本卖价</span>
        <span>{holdingPrice(before.price)}</span>
        <span>{holdingPrice(after.price)}</span>
      </div>
      <div>
        <span>回本需涨</span>
        <span>{percent(before.rise)}</span>
        <span>{percent(after.rise)}</span>
      </div>
      <small>保本卖价和回本涨幅含清仓费用。</small>
    </details>
  );
}

function LotTable({
  basis,
  step,
  price,
  select,
}: Pick<Props, 'basis' | 'select'> & { step: number; price: number }) {
  let rows;
  try {
    rows = compareLots(basis, price, step);
  } catch (error) {
    return <small>{error instanceof Error ? error.message : '请核对对比参数。'}</small>;
  }
  return (
    <details className={ui.comparison}>
      <summary>补仓对比 · 按 {holdingPrice(price)} 元</summary>
      <div>
        <span>买入股数</span>
        <span>含费投入</span>
        <span>新成本</span>
      </div>
      {rows.map(row => (
        <button type="button" key={row.quantity} onClick={() => select(price, row.quantity)}>
          <span>{int.format(row.quantity)}</span>
          <span>{amount(row.cash)}</span>
          <span>{holdingPrice(row.after.average)}</span>
        </button>
      ))}
      <small>点击行带入加减仓试算，对比不限预算。</small>
    </details>
  );
}

export function CostPlanner({ basis, position, reference, select, cash }: Props) {
  const request = requestFor(position);
  let result;
  let message = '请填写试算参数。';
  try {
    if (request) result = planCost(basis, request);
  } catch (error) {
    message = error instanceof Error ? error.message : '请检查试算参数。';
  }
  const price = position.method === '反推价格' ? result?.price : position.price;
  return (
    <>
      {result && request ? (
        <>
          <PlanResult {...{ basis, result, reference, request }} />
          {cash != null && <Shortfall cash={cash} required={result.cash} />}
          <RecoveryTable {...{ basis, result, reference }} />
        </>
      ) : (
        <small role="status">{message}</small>
      )}
      {!!price && !!position.step && (
        <LotTable basis={basis} step={position.step} price={price} select={select} />
      )}
    </>
  );
}
