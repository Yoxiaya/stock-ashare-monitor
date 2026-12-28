import { Button, InputNumber } from 'antd';
import type { TradeForm } from './useTradeForm';

export function TradeFee({ form }: { form: TradeForm }) {
  const { kind, fee, setFee, isAutomatic, estimate, recalculate } = form;
  return (
    <div className="trade-fee">
      <div className="fee-label">
        <label htmlFor="position-fee">交易费用（元）{isAutomatic && ' · 预估'}</label>
        {kind !== 'opening' && fee != null && form.feeSource !== 'confirmed' && (
          <button type="button" onClick={() => setFee(fee)}>
            确认金额
          </button>
        )}
        {form.feeSource === 'confirmed' && <small>已确认</small>}
      </div>
      <div className="trade-fee-input">
        <InputNumber
          id="position-fee"
          controls={false}
          min={0}
          precision={2}
          placeholder="留空待补，免手续费填 0"
          value={fee}
          onChange={value => setFee(value)}
        />

        {kind !== 'opening' && (
          <Button
            htmlType="button"
            disabled={estimate == null}
            onClick={recalculate}
            title="按佣金万2.5、最低5元重新估算并恢复自动计算"
          >
            计算
          </Button>
        )}
      </div>
    </div>
  );
}
