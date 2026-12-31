import { CashForm, Initialize, type Save } from './CashForm';
import { useRef, useState } from 'react';

import type { ViewState } from '@/shared/domain';
import { fundsSummary, type FundsAccount, type FundsSummary } from '@/shared/domain/portfolio/funds';
import { amount, signedAmount, minuteClock } from '@/renderer/format';
import { run, show } from '@/renderer/store/store';
import { ToolHeader } from '../ToolHeader';
import { selectPortfolio } from '../portfolio-model';
import { AssetChart } from './AssetChart';
import ui from '../tools.module.css';
import css from './funds.module.css';

interface Props {
  state: ViewState;
  back: () => void;
}
function Ledger({
  report,
  account,
  mode,
}: {
  report: FundsSummary;
  account: FundsAccount;
  mode: ViewState['mode'];
}) {
  const rows = report.ledger.toReversed();
  return (
    <div className={css.ledger}>
      {rows.map((row, index) => (
        <div key={row.id}>
          {rows[index - 1]?.day !== row.day && <h3>{row.day}</h3>}
          <div className={css.line}>
            <span>{row.label}</span>
            <b>{signedAmount(row.cash)}</b>
          </div>
          <small>
            {minuteClock.format(row.at)} · {row.note}
          </small>
          <div className={css.line}>
            <small>余额 {amount(row.balance)}</small>
            {row.manual && (
              <button
                onClick={() =>
                  show({
                    kind: 'confirm',
                    title: '撤销' + row.label,
                    description: '删除这笔 ' + signedAmount(row.cash) + ' 元的记录并重新计算余额？',
                    command: { type: 'funds', mode, action: 'remove', id: row.id },
                  })
                }
              >
                撤销
              </button>
            )}
          </div>
        </div>
      ))}
      <h3>
        期初现金 · {new Date(account.initializedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
      </h3>
      {amount(account.initialCash)}
    </div>
  );
}
function Dashboard({
  state,
  account,
  market,
  save,
}: {
  state: ViewState;
  account: FundsAccount;
  market: number | null;
  save: Save;
}) {
  const [page, setPage] = useState('资金流水');
  const report = fundsSummary(account, state.positions, market);
  return (
    <>
      <div className={css.stats}>
        <span>
          可用资金<b>{amount(report.cash)}</b>
        </span>
        <span>
          总资产<b>{amount(report.total)}</b>
        </span>
        <span>
          净投入<b>{amount(report.net)}</b>
        </span>
        <span>
          累计盈亏<b>{signedAmount(report.profit)}</b>
        </span>
      </div>
      {report.cash < 0 && <small role="alert">余额不足，请核对交易或校准资金。</small>}
      <div className={css.buttons}>
        {['资金流水', '记一笔', '资产走势'].map(label => (
          <button key={label} aria-pressed={page === label} onClick={() => setPage(label)}>
            {label}
          </button>
        ))}
      </div>
      {page === '资金流水' ? (
        <Ledger report={report} account={account} mode={state.mode} />
      ) : page === '记一笔' ? (
        <CashForm cash={report.cash} save={save} />
      ) : (
        <AssetChart account={account} books={state.positions} report={report} />
      )}
      <small>本地估算，未扣冻结资金。买卖自动关联，已有持仓按成本转入。待补费用暂按零计。</small>
    </>
  );
}
export function FundsPage({ state, back }: Props) {
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  const market = selectPortfolio(state, Date.now()).summary.value;
  const save: Save = async input => {
    if (pending.current) return;
    pending.current = true;
    const message = await run({ type: 'funds', mode: state.mode, ...input });
    pending.current = false;
    setError(message || '');
    if (!message) refresh(value => value + 1);
  };
  return (
    <section className={ui.page} aria-label="资金管理">
      <ToolHeader tab="资金管理" back={back} />
      <div className={css.body}>
        {state.hidePositions ? (
          <p>资金已隐藏，请在持仓页点击眼睛显示。</p>
        ) : state.funds ? (
          <Dashboard key={revision} account={state.funds} state={state} market={market} save={save} />
        ) : (
          <Initialize market={market} save={save} />
        )}
        {error && <small role="alert">{error}</small>}
      </div>
    </section>
  );
}
