import { InputNumber, Segmented } from 'antd';
import { amount, holdingPrice } from '@/renderer/format';
import { estimateTradeFee } from '@/shared/domain/portfolio/fees';
import type { Basis } from '@/shared/domain/portfolio/cost-plan';
import type { CalculatorForm } from './useCalculatorForm';
import ui from './trade.module.css';

interface FieldProps {
  label: string;
  id: string;
  value: number | null;
  onChange: (value: number | null) => void;
  precision?: number;
  placeholder?: string;
  reference?: number;
}

function Field({ label, id, value, onChange, precision = 0, placeholder, reference }: FieldProps) {
  return (
    <div className={ui.priceField}>
      <div>
        <label htmlFor={id}>{label}</label>
        {reference != null && (
          <button type="button" onClick={() => onChange(reference)}>
            现价
          </button>
        )}
      </div>
      <InputNumber
        id={id}
        controls={false}
        min={0}
        precision={precision}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
      />
    </div>
  );
}

export function BasisFields({ form, basis }: { form: CalculatorForm; basis: Basis | null }) {
  if (form.book)
    return (
      <small>
        {basis ? '当前成本 ' + holdingPrice(basis.cost / basis.quantity) + ' 元' : '已清仓，暂无持仓成本。'}
      </small>
    );
  return (
    <div className={ui.leg}>
      <Field
        label="原持股数"
        id="calc-held"
        value={form.position.held}
        onChange={held => form.updatePosition({ held })}
      />
      <Field
        label="原成本价"
        id="calc-average"
        precision={4}
        value={form.position.average}
        onChange={average => form.updatePosition({ average })}
      />
    </div>
  );
}

function PlanAmounts({ form, reference }: { form: CalculatorForm; reference?: number }) {
  const { position, updatePosition, isFund } = form;
  const { method, price, count, target, budget } = position;
  return (
    <div className={ui.leg}>
      {method === '反推价格' ? (
        <Field id="plan-count" label="买入股数" value={count} onChange={count => updatePosition({ count })} />
      ) : (
        <Field
          id="plan-price"
          label="买入价"
          precision={isFund ? 3 : 2}
          value={price}
          reference={reference}
          onChange={price => updatePosition({ price })}
        />
      )}
      {method === '按资金' ? (
        <Field
          id="plan-budget"
          label="可用资金（元）"
          precision={2}
          value={budget}
          onChange={budget => updatePosition({ budget })}
        />
      ) : (
        <Field
          id="plan-target"
          label="目标成本"
          precision={4}
          value={target}
          onChange={target => updatePosition({ target })}
        />
      )}
    </div>
  );
}

export function PlanInputs({ form, reference }: { form: CalculatorForm; reference?: number }) {
  const { position, updatePosition } = form;
  const { method, step } = position;
  return (
    <>
      <Segmented
        block
        options={['反推数量', '反推价格', '按资金']}
        value={method}
        onChange={value => {
          if (value === '反推数量' || value === '反推价格' || value === '按资金')
            updatePosition({ method: value });
        }}
      />
      <PlanAmounts form={form} reference={reference} />
      <Field
        id="plan-step"
        label={method === '反推价格' ? '对比步长（股）' : '数量步长（股）'}
        value={step}
        onChange={step => updatePosition({ step })}
      />
    </>
  );
}

interface SingleInputProps {
  form: CalculatorForm;
  reference?: number;
  basis: Basis | null;
}

export function SingleInputs({ form, reference, basis }: SingleInputProps) {
  const { position, updatePosition, isFund } = form;
  const { action, count, price, fee } = position;
  const estimate = estimateTradeFee({ kind: action, quantity: count, price, isFund });
  return (
    <>
      <Segmented
        block
        options={['加仓', '减仓']}
        value={action === 'sell' ? '减仓' : '加仓'}
        onChange={value => updatePosition({ action: value === '减仓' ? 'sell' : 'buy', fee: null })}
      />
      <div className={ui.leg}>
        <Field
          id="calc-quantity"
          label="交易股数"
          value={count}
          onChange={count => updatePosition({ count })}
        />
        <Field
          id="calc-price"
          label="成交价"
          precision={4}
          value={price}
          reference={reference}
          onChange={price => updatePosition({ price })}
        />
      </div>
      {action === 'sell' && basis && (
        <button className="fee-back" onClick={() => updatePosition({ count: basis.quantity })}>
          全部减仓
        </button>
      )}
      <Field
        id="calc-fee"
        label={fee == null ? '预估费用（元）' : '手填费用 · 清空恢复估算'}
        precision={2}
        placeholder={estimate == null ? '自动估算' : amount(estimate)}
        value={fee}
        onChange={fee => updatePosition({ fee })}
      />
    </>
  );
}
