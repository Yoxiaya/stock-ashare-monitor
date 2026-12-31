import { useState } from 'react';
import { InputNumber, Button } from 'antd';
import type { Mode } from '@/shared/domain';
import { reconcileBalances, type FundsSummary } from '@/shared/positions';
import { show } from '@/renderer/store/store';
import { amount, clock, signedAmount } from '@/renderer/format';
import css from './review.module.css';

interface Props {
  funds: FundsSummary;
  mode: Mode;
  openFunds: () => void;
  hasWarning: boolean;
}
type Comparison = ReturnType<typeof reconcileBalances>;
interface Report extends Comparison {
  at: number;
  hasWarning: boolean;
}
function BalanceRow({ label, value }: { label: string; value: Comparison['total'] }) {
  if (value.broker === null) return null;
  const difference = value.difference;
  return (
    <div className={css.result}>
      <div>
        <b>{label}</b>
        <strong className={difference ? css.delta : undefined}>
          {difference === null ? '无法核对' : difference === 0 ? '一致' : signedAmount(difference)}
        </strong>
      </div>
      <small>
        本地 {amount(value.local)} · 券商 {amount(value.broker)}
      </small>
    </div>
  );
}
function confirmCash(mode: Mode, report: Report) {
  const { broker, difference } = report.cash;
  if (broker === null || !difference) return;
  show({
    kind: 'confirm',
    title: '确认校准可用资金',
    description:
      '将本地余额从 ' +
      amount(report.cash.local) +
      ' 调整至 ' +
      amount(broker) +
      ' 元。差额 ' +
      signedAmount(difference) +
      ' 元计入本金，不计盈亏。请先排除挂单冻结、漏记交易和待补费用。',
    command: {
      type: 'funds',
      action: 'add',
      mode,
      kind: '余额校准',
      amount: broker,
      note: '券商可用资金对账',
    },
  });
}
function Results({ report, mode, currentCash }: { report: Report; mode: Mode; currentCash: number }) {
  const changed = currentCash !== report.cash.local;
  return (
    <div className={css.results} aria-live="polite">
      <small>{clock.format(report.at)} · 差额为券商减本地（元）</small>
      <BalanceRow label="总资产" value={report.total} />
      <BalanceRow label="可用资金" value={report.cash} />
      {!!report.residual && (
        <small>扣除可用资金差额后还差 {signedAmount(report.residual)} 元，请核对持仓、报价和冻结资金。</small>
      )}
      {report.hasWarning && report.total.broker !== null && (
        <small>部分持仓报价缺失或未更新，请核实行情。</small>
      )}
      {changed ? (
        <small role="status">余额已变化，请重新核对。</small>
      ) : (
        !!report.cash.difference && (
          <button className={css.link} onClick={() => confirmCash(mode, report)}>
            按券商可用资金校准 ›
          </button>
        )
      )}
    </div>
  );
}
export function BalanceCheck({ funds, mode, openFunds, hasWarning }: Props) {
  const [total, setTotal] = useState<number | null>(null);
  const [cash, setCash] = useState<number | null>(null);
  const [report, setReport] = useState<Report>();
  const compare = () =>
    setReport({ ...reconcileBalances(funds, { total, cash }), at: Date.now(), hasWarning });
  const invalid = [total, cash].some(
    value => value !== null && (!Number.isFinite(value) || value < 0 || value > 1e12),
  );
  return (
    <section className={css.card} aria-label="资金对账">
      <div className={css.head}>
        <b>资金对账</b>
        <button className={css.link} onClick={openFunds}>
          资金流水 ›
        </button>
      </div>
      <div className={css.fields}>
        <BalanceInput
          name="总资产"
          local={funds.total}
          value={total}
          change={value => {
            setTotal(value);
            setReport(undefined);
          }}
        />
        <BalanceInput
          name="可用资金"
          local={funds.cash}
          value={cash}
          change={value => {
            setCash(value);
            setReport(undefined);
          }}
        />
      </div>
      <small>可单独填写一项，核对不会修改账本。</small>
      {invalid && <small role="alert">请填写有效的非负金额。</small>}
      <Button type="primary" block disabled={invalid || (total === null && cash === null)} onClick={compare}>
        {report ? '重新核对' : '开始核对'}
      </Button>
      {report && <Results report={report} mode={mode} currentCash={funds.cash} />}
    </section>
  );
}

interface InputProps {
  name: string;
  local: number | null;
  value: number | null;
  change: (value: number | null) => void;
}
function BalanceInput({ name, local, value, change }: InputProps) {
  return (
    <label>
      本地{name}
      <b>{amount(local)}</b>
      <InputNumber
        aria-label={'券商' + name}
        placeholder={'券商' + name}
        controls={false}
        min={0}
        precision={2}
        value={value}
        onChange={change}
      />
    </label>
  );
}
