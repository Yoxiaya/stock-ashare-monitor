import { useState } from 'react';
import { Button } from 'antd';
import { notify, run } from '@/renderer/store/store';
import type { Mode } from '@/shared/domain';
import type { PositionBook, Trade } from '@/shared/domain/portfolio/types';
import ui from './trade.module.css';

export interface LedgerActions {
  mode: Mode;
  busy: boolean;
  setBusy: (value: boolean) => void;
  edit: (book: PositionBook, trade: Trade, timeMode?: 'match') => void;
  preview: (book: PositionBook, trade: Trade) => void;
}

type Props = LedgerActions & { book: PositionBook; trade: Trade };

export function TradeActions({ mode, busy, setBusy, edit, book, trade, preview }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  async function removeTrade() {
    if (busy) return;
    setBusy(true);
    const message = await run({
      type: 'position',
      mode,
      action: 'delete-trade',
      symbol: book.symbol,
      tradeId: trade.id,
    });
    setBusy(false);
    if (message) return setError(message);
    notify('已删除，可在数据管理撤销');
  }
  function cancel() {
    setError('');
    setConfirming(false);
  }
  if (!confirming)
    return <TradeButtons {...{ book, trade, busy, edit, preview }} onRemove={() => setConfirming(true)} />;
  return (
    <div className={ui.confirm}>
      <small>
        {book.trades.length === 1 ? '删除最后一笔将移除该持仓。' : '删除此笔将重新计算持仓。'}
        历史日历快照保留。
      </small>
      {error && <div role="alert">{error}</div>}
      <Button size="small" disabled={busy} onClick={cancel}>
        取消
      </Button>
      <Button size="small" danger disabled={busy} onClick={removeTrade}>
        确认删除
      </Button>
    </div>
  );
}

type ButtonProps = Omit<Props, 'mode' | 'setBusy'> & { onRemove: () => void };

function TradeButtons({ book, trade, busy, edit, preview, onRemove }: ButtonProps) {
  return (
    <>
      <div className={ui.actions}>
        <button disabled={busy} onClick={() => edit(book, trade)}>
          编辑
        </button>
        <button disabled={busy} onClick={onRemove}>
          删除
        </button>
      </div>
      {trade.kind !== 'opening' && (
        <div>
          <button className={ui.tryTrade} disabled={busy} onClick={() => edit(book, trade, 'match')}>
            重新匹配时间
          </button>

          <button className={ui.tryTrade} disabled={busy} onClick={() => preview(book, trade)}>
            做 T 试算
          </button>
        </div>
      )}
    </>
  );
}
