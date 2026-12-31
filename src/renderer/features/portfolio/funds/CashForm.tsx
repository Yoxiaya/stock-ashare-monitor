import { useState } from 'react';
import { Input, InputNumber, Button, Select } from 'antd';

import { cashKinds, type FundsAction } from '@/shared/domain/portfolio/funds';
import { amount, signedAmount } from '@/renderer/format';
import css from './funds.module.css';

export type Save = (input: FundsAction) => Promise<void>;
export function Initialize({ market, save }: { market: number | null; save: Save }) {
  const [cash, setCash] = useState<number | null>(null);
  const [net, setNet] = useState<number | null>(null);
  return (
    <div className={css.panel}>
      <b>从当前余额开始</b>
      <small>请先核对持仓。此前交易已包含在余额里，后续补费也不会重复扣款。</small>
      <label>
        当前可用资金（元）
        <InputNumber
          aria-label="当前可用资金"
          value={cash}
          precision={2}
          min={0}
          controls={false}
          onChange={setCash}
        />
      </label>
      <label>
        历史净入金（选填）
        <InputNumber
          aria-label="历史净入金"
          placeholder="留空从当前资产计算盈亏"
          value={net}
          precision={2}
          controls={false}
          onChange={setNet}
        />
      </label>
      <div>
        持仓市值（最近报价） <b>{amount(market)}</b>
      </div>
      <div>
        期初总资产 <b>{amount(market === null || cash === null ? null : market + cash)}</b>
      </div>
      {market === null && <small>请等待全部持仓报价到齐。</small>}
      <Button
        type="primary"
        disabled={market === null || cash === null}
        onClick={() => cash !== null && void save({ action: 'start', cash, priorNet: net ?? undefined })}
      >
        启用资金管理
      </Button>
    </div>
  );
}
export function CashForm({ save, cash }: { save: Save; cash: number }) {
  const [kind, setKind] = useState<(typeof cashKinds)[number]>('入金');
  const [value, setValue] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const adjust = kind === '余额校准';
  return (
    <div className={css.panel}>
      <Select
        aria-label="资金类型"
        value={kind}
        onChange={next => {
          setKind(next);
          setValue(null);
        }}
        options={cashKinds.map(value => ({ value, label: value }))}
      />
      <InputNumber
        aria-label="资金金额"
        placeholder={adjust ? '券商实际可用余额' : '金额（元）'}
        min={adjust ? 0 : 0.01}
        precision={2}
        controls={false}
        value={value}
        onChange={setValue}
      />
      {adjust && value !== null && <small>校准差额 {signedAmount(value - cash)} 元，不计盈亏</small>}
      <Input
        maxLength={120}
        placeholder={adjust ? '校准原因（必填）' : '备注（选填）'}
        value={note}
        onChange={event => setNote(event.target.value)}
      />
      <Button
        type="primary"
        disabled={value === null || (adjust ? !note.trim() || cash === value : !value)}
        onClick={() => value !== null && void save({ action: 'add', kind, amount: value, note })}
      >
        确认{kind}
      </Button>
    </div>
  );
}
