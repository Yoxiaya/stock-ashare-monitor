import type { UndoInfo } from '@/shared/domain';
import { UndoDeletion } from './UndoDeletion';
import { RoundTripSummary } from './RoundTripSummary';
import { TradeActions, type LedgerActions } from './TradeActions';
import { Button } from 'antd';
import {
  timeSource,
  feeStatus,
  feeTrades,
  type FeeRange,
  roundTrips,
  type PositionBook,
  type Trade,
} from '@/shared/positions';
import { amount, clock } from '@/renderer/format';
import { kinds, type Row } from './portfolio-model';

interface HistoryProps extends LedgerActions {
  undo?: UndoInfo;
  range?: FeeRange;
  history: string;
  all: Row[];
  hidden: boolean;
  remove: (book: PositionBook) => void;
}
function FeeNote({ trade }: { trade: Trade }) {
  if (trade.kind === 'opening') return trade.fee > 0 ? <small>期初费用 {amount(trade.fee)} 元</small> : null;
  const status = feeStatus(trade);
  if (status === 'pending')
    return (
      <span className="fee-note">
        <i className="fee-dot" />
        费用待补
      </span>
    );
  const label = { confirmed: '已确认', estimated: '预估', legacy: '历史未分类' }[status];
  return (
    <small>
      费用 {amount(trade.fee)} 元 · <span className={'fee-' + status}>{label}</span>
    </small>
  );
}

function historyGroups(history: string, all: Row[], range?: FeeRange) {
  const records = all
    .filter(row => history === '*' || row.symbol === history)
    .flatMap(row => (range ? feeTrades(row.book, range) : row.book.trades).map(trade => ({ row, trade })))
    .toSorted(
      (a, b) =>
        b.trade.day.localeCompare(a.trade.day) ||
        Number(a.trade.kind === 'opening') - Number(b.trade.kind === 'opening') ||
        b.trade.at - a.trade.at,
    );
  const grouped = new Map<string, typeof records>();
  for (const record of records) {
    const day = record.trade.day;
    grouped.set(day, [...(grouped.get(day) ?? []), record]);
  }
  const trips = all
    .filter(row => history === '*' || row.symbol === history)
    .map(row => ({ name: row.name, symbol: row.symbol, days: roundTrips(row.book) }));
  return { grouped, trips };
}

function LedgerDays({ grouped, trips, ...actions }: ReturnType<typeof historyGroups> & LedgerActions) {
  return Array.from(grouped, ([date, list]) => {
    const results = trips.flatMap(({ name, symbol, days }) => {
      const result = days.get(date);
      return result ? [{ name, symbol, ...result }] : [];
    });
    return (
      <section key={date} className="ledger-day">
        <div className="ledger-heading">
          <b>{date}</b>
          <small>{list.length} 笔</small>
        </div>
        <RoundTripSummary results={results} />
        {list.map(({ row, trade }) => (
          <div className="position-record" key={row.symbol + trade.id}>
            <small>
              {trade.kind === 'opening' ? '期初' : clock.format(trade.timing?.at ?? trade.at)} · {row.symbol}
            </small>
            <b>
              {row.name} · {kinds[trade.kind]}
            </b>
            <span>
              {trade.quantity} 股 × {trade.price} 元
            </span>
            {trade.kind !== 'opening' && (
              <small>
                {timeSource(trade)}
                {trade.timing && trade.timing.at !== trade.at && ' · 流水 ' + clock.format(trade.at)}
              </small>
            )}
            <FeeNote trade={trade} />
            <TradeActions {...actions} book={row.book} trade={trade} />
          </div>
        ))}
      </section>
    );
  });
}
export function TradeHistory({ undo, history, all, hidden, remove, range, ...actions }: HistoryProps) {
  const { grouped, trips } = historyGroups(history, all, range);
  return (
    <>
      {!hidden && undo && (history === '*' || undo.symbol === history) && (
        <UndoDeletion mode={actions.mode} undo={undo} busy={actions.busy} />
      )}
      {hidden ? (
        <p>请先显示持仓数据，再查看流水。</p>
      ) : !grouped.size ? (
        <p>暂无交易流水</p>
      ) : (
        <LedgerDays grouped={grouped} trips={trips} {...actions} />
      )}
      {!range &&
        !hidden &&
        all
          .filter(row => !row.quantity && (history === '*' || row.symbol === history))
          .map(row => (
            <Button key={row.symbol} type="text" danger size="small" onClick={() => remove(row.book)}>
              删除 {row.name} 的清仓流水
            </Button>
          ))}
    </>
  );
}
