import { amount, holdingPrice, int } from '@/renderer/format';
import { projectPosition, type Basis } from '@/shared/domain/portfolio/cost-plan';
import type { PositionDraft } from './calculator-draft';
import ui from './trade.module.css';

export function TradePreview({ basis, position }: { basis: Basis; position: PositionDraft }) {
  const { action: kind, count: quantity, price, fee } = position;
  if (!quantity || !price) return <small>填写股数和价格即可试算。</small>;
  let result;
  try {
    result = projectPosition(basis, kind, quantity, price, fee);
  } catch (error) {
    return <small role="alert">{error instanceof Error ? error.message : '请核对试算参数。'}</small>;
  }
  const { after, cash } = result;
  return (
    <div className={ui.preview} aria-live="polite">
      <div>
        持股{' '}
        <b>
          {int.format(basis.quantity)} → {int.format(after.quantity)} 股
        </b>
      </div>
      <div>
        成本价{' '}
        <b>
          {holdingPrice(basis.cost / basis.quantity)} →{' '}
          {after.quantity ? holdingPrice(after.average) : '清仓'}
        </b>
      </div>
      <div>
        {kind === 'buy' ? '含费支出' : '卖出净额'} <b>{amount(cash)} 元</b>
      </div>
    </div>
  );
}
