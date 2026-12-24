import { Eye, EyeOff, ReceiptText, History, Plus } from 'lucide-react';
import { needsFee } from '@/shared/positions';
import { amount, signedAmount, percent, trend } from '@/renderer/format';
import { type Portfolio } from './portfolio-model';
import { type PortfolioActions } from './usePortfolioActions';

interface SummaryProps {
  portfolio: Portfolio;
  hidden: boolean;
  large: boolean;
  daily: boolean;
  actions: PortfolioActions;
}

function PositionTools({
  actions,
  hidden,
  portfolio,
}: Pick<SummaryProps, 'actions' | 'hidden' | 'portfolio'>) {
  const { setEditor, setHistory, togglePrivacy } = actions;
  const pending = !hidden && portfolio.all.some(row => row.book.trades.some(needsFee));
  return (
    <div className="position-tools">
      <span>持仓市值（元）</span>
      <button
        className="icon-button"
        title={hidden ? '显示持仓数据' : '隐藏持仓数据'}
        id="position-eye"
        onClick={togglePrivacy}
      >
        {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      <button
        className="icon-button"
        id="position-fees"
        title="费用分析"
        aria-label="费用分析"
        onClick={() => actions.setFeesOpen(true)}
      >
        <ReceiptText size={15} />
      </button>
      <button className="icon-button" title="交易流水" id="position-history" onClick={() => setHistory('*')}>
        <History size={15} />
        {pending && <i className="fee-dot" title="有交易费用待补" />}
      </button>
      <button
        className="icon-button"
        title="添加持仓"
        id="position-add"
        onClick={() => setEditor({ kind: 'opening' })}
      >
        <Plus size={17} />
      </button>
    </div>
  );
}

export function PortfolioSummary({ portfolio, hidden, large, daily, actions }: SummaryProps) {
  const { summary, all, rows } = portfolio;
  const { setPrefs } = actions;
  const mask = (value: string) => (hidden ? '••••' : value);
  const hasClosed = all.some(row => row.traded && !row.quantity);
  return (
    <div className="position-head">
      <PositionTools actions={actions} hidden={hidden} portfolio={portfolio} />
      <div className="position-totals">
        <strong>{mask(amount(summary.value))}</strong>
        <button
          aria-pressed={!large && daily}
          onClick={() => setPrefs({ daily: true, sort: large ? { key: 'daily', desc: true } : null })}
        >
          当日盈亏
          <Profit hidden={hidden} value={summary.daily} pct={summary.dailyPct} />
        </button>
        <button
          aria-pressed={!large && !daily}
          onClick={() => setPrefs({ daily: false, sort: large ? { key: 'floating', desc: true } : null })}
        >
          持仓盈亏
          <Profit hidden={hidden} value={summary.floating} pct={summary.returnPct} />
        </button>
      </div>
      {!hidden && large && summary.value != null && summary.value > 0 && (
        <div className="position-weights" aria-label="持仓占比">
          {rows.map((row, index) => (
            <i
              key={row.symbol}
              style={{
                flex: row.value ?? 0,
                background: ['#8dbbff', '#62d6aa', '#f6c26b', '#c792ea', '#7fd3f2'][index % 5],
              }}
              title={row.name + ' ' + (((row.value ?? 0) / summary.value!) * 100).toFixed(2) + '%'}
            />
          ))}
        </div>
      )}
      {hasClosed && <small>当日盈亏含已清仓股票</small>}
      {summary.daily == null && <small>部分报价或昨收缺失，当日盈亏暂不可算</small>}
    </div>
  );
}
export function Profit({
  value,
  pct,
  hidden,
}: {
  value: number | null;
  pct: number | null;
  hidden: boolean;
}) {
  const mask = (value: string) => (hidden ? '••••' : value);
  return (
    <span className={hidden ? 'flat' : trend(value)}>
      <b>{mask(signedAmount(value))}</b>
      <small>{mask(percent(pct))}</small>
    </span>
  );
}
