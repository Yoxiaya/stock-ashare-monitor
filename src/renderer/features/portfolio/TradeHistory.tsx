import { Button, Modal } from 'antd';

import { needsFee, roundTrips, type PositionBook, type Trade } from '../../../shared/positions';

import { amount, clock, signedAmount, trend } from '../../format';
import ui from '../../app/shell.module.css';
import { kinds, type Row } from './portfolio-model';

interface HistoryProps {
  history: string;
  all: Row[];
  hidden: boolean;
  edit: (book: PositionBook, trade: Trade) => void;
  remove: (book: PositionBook) => void;
  close: () => void;
}
export function TradeHistory({ history, all, hidden, edit, remove, close }: HistoryProps) {
  const records = all
    .filter(row => history === '*' || row.symbol === history)
    .flatMap(row => row.book.trades.map(trade => ({ row, trade })))
    .sort(
      (a, b) =>
        b.trade.day.localeCompare(a.trade.day) ||
        Number(a.trade.kind === 'opening') - Number(b.trade.kind === 'opening') ||
        b.trade.at - a.trade.at,
    );
  const grouped = new Map<string, typeof records>();
  for (const record of records) {
    const list = grouped.get(record.trade.day) ?? [];
    list.push(record);
    grouped.set(record.trade.day, list);
  }
  const trips = all
    .filter(row => history === '*' || row.symbol === history)
    .map(row => ({ name: row.name, symbol: row.symbol, days: roundTrips(row.book) }));
  return (
    <Modal open centered width={390} title="交易流水" className={ui.dialog} footer={null} onCancel={close}>
      {hidden ? (
        <p>请先显示持仓数据，再查看流水。</p>
      ) : !records.length ? (
        <p>暂无交易流水</p>
      ) : (
        Array.from(grouped, ([date, list]) => {
          const results = trips.flatMap(({ name, symbol, days }) => {
            const result = days.get(date);
            return result ? [{ name, symbol, ...result }] : [];
          });
          const net = results.reduce((sum, r) => sum + r.net, 0);
          return (
            <section key={date} className="ledger-day">
              <div className="ledger-heading">
                <b>{date}</b>
                <small>{list.length} 笔</small>
              </div>
              {results.length > 0 && (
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
              )}
              {list.map(({ row, trade }) => (
                <div className="position-record" key={trade.id}>
                  <small>
                    {trade.kind === 'opening' ? '期初' : clock.format(trade.at)} · {row.symbol}
                  </small>
                  <b>
                    {row.name} · {kinds[trade.kind]}
                  </b>
                  <span>
                    {trade.quantity} 股 × {trade.price} 元
                  </span>
                  {needsFee(trade) ? (
                    <span className="fee-note">
                      <i className="fee-dot" />
                      费用待补
                    </span>
                  ) : (
                    (trade.kind !== 'opening' || trade.fee > 0) && <small>费用 {amount(trade.fee)} 元</small>
                  )}
                  <button onClick={() => edit(row.book, trade)}>编辑</button>
                </div>
              ))}
            </section>
          );
        })
      )}
      {!hidden &&
        all
          .filter(row => !row.quantity && (history === '*' || row.symbol === history))
          .map(row => (
            <Button key={row.symbol} type="text" danger size="small" onClick={() => remove(row.book)}>
              删除 {row.name} 的清仓流水
            </Button>
          ))}
    </Modal>
  );
}
