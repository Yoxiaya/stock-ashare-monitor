import { amount, signedAmount, trend } from '@/renderer/format';

interface Trip {
  symbol: string;
  name: string;
  quantity: number;
  net: number;
  gross: number;
  fees: number;
  pending: boolean;
}
export function RoundTripSummary({ results }: { results: Trip[] }) {
  if (!results.length) return null;
  const net = results.reduce((sum, r) => sum + r.net, 0);
  return (
    <details className="trade-profit">
      <summary>
        做 T {results.some(r => r.pending) ? '预估' : '净盈亏'}{' '}
        <b className={trend(net)}>{signedAmount(net)}</b>
      </summary>
      {results.map(r => (
        <div key={r.symbol}>
          <b>
            {r.name} · {r.quantity} 股
          </b>{' '}
          <span className={trend(r.net)}>{signedAmount(r.net)}</span>
          <div>
            价差收益 {amount(r.gross)} · 费用 {amount(r.fees)}
            {r.pending && '（待补）'}
          </div>
        </div>
      ))}
      <small>同股同日按成交先后配对，费用按股数分摊。结果已包含在当日盈亏中。</small>
    </details>
  );
}
