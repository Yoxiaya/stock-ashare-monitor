import { useEffect, useRef, type CSSProperties } from 'react';
import { ArrowLeftRight, ArrowUpDown, GripVertical, Maximize2, Pin } from 'lucide-react';
import { chinaClock, quoteValue, type Stock, type ViewState } from '@/shared/domain';
import { miniCellWidth, miniGrip, miniRowHeight, miniStocks } from '@/shared/window-prefs';
import { amount, clock, percent, signedAmount, status, trend } from '@/renderer/format';
import { mutedStates, watchStatus } from '@/renderer/components/stock-row';
import { act } from '@/renderer/store/store';
import css from './mini.module.css';

function QuoteRow({ stock, state }: { stock: Stock; state: ViewState }) {
  const { symbol, name } = stock;
  const quote = state.quotes[symbol];
  const pct = quote ? quoteValue(quote, 'change') : null;
  const label = status(state, symbol, quote);
  const muted = mutedStates.has(watchStatus(label));
  const title = [name, symbol, label, quote && clock.format(quote.at)].filter(Boolean).join(' · ');
  return (
    <div className={css.row} title={title}>
      <span>{name || symbol.slice(3)}</span>
      <b className={muted ? 'flat' : trend(pct)}>{amount(quote?.price, symbol)}</b>
      <span className={muted ? 'flat' : trend(pct)}>{percent(pct)}</span>
    </div>
  );
}

function Handle({ horizontal, pinned }: { horizontal: boolean; pinned: boolean }) {
  const Icon = horizontal ? ArrowUpDown : ArrowLeftRight;
  return (
    <div className={css.handle}>
      <div className={css.grip}>
        <GripVertical size={13} />
      </div>
      <div className={css.tools}>
        <button
          title={horizontal ? '竖向列表' : '横向行情条'}
          onClick={() =>
            void act({
              type: 'window-tools',
              action: 'prefs',
              patch: { direction: horizontal ? 'vertical' : 'horizontal' },
            })
          }
        >
          <Icon size={13} />
        </button>
        <button
          title={pinned ? '取消置顶' : '置顶'}
          aria-pressed={pinned}
          onClick={() => void act({ type: 'window-tools', action: 'prefs', patch: { pinned: !pinned } })}
        >
          <Pin size={13} />
        </button>
        <button title="恢复小窗" onClick={() => void act({ type: 'window-tools', action: 'mini' })}>
          <Maximize2 size={13} />
        </button>
      </div>
    </div>
  );
}
function useMiniList(count: number, horizontal: boolean, source: string) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void act({ type: 'window-tools', action: 'resize' });
  }, [count, horizontal]);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    element.scrollTo(0, 0);
    if (!horizontal) return;
    const scroll = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      element.scrollBy({ left: Math.sign(event.deltaY) * miniCellWidth });
    };
    element.addEventListener('wheel', scroll, { passive: false });
    return () => element.removeEventListener('wheel', scroll);
  }, [horizontal, source]);
  return list;
}
export function MiniQuotes({ state }: { state: ViewState }) {
  const { source, direction, pinned } = state.windowTools.prefs;
  const horizontal = direction === 'horizontal';
  const stocks = miniStocks(state, source);

  const today = state.profits[chinaClock(Date.now()).date];
  const list = useMiniList(
    stocks.length + (horizontal && today && !state.hidePositions ? 1 : 0),
    horizontal,
    source,
  );
  const dimensions = {
    '--row-height': miniRowHeight + 'px',
    '--cell-width': miniCellWidth + 'px',
    '--grip': miniGrip + 'px',
  } as CSSProperties;
  return (
    <main
      aria-label="极简行情"
      className={css.mini}
      data-horizontal={horizontal}
      style={dimensions}
      onContextMenu={event => {
        event.preventDefault();
        void act({ type: 'window-tools', action: 'menu' });
      }}
    >
      <Handle horizontal={horizontal} pinned={pinned} />
      <div
        ref={list}
        className={css.list}
        onDoubleClick={() => void act({ type: 'window-tools', action: 'mini' })}
      >
        {stocks.map(stock => (
          <QuoteRow key={stock.symbol} state={state} stock={stock} />
        ))}
        {!stocks.length && <div className={css.empty}>右键切换来源 · 双击返回</div>}
        {horizontal && stocks.length > 0 && today && !state.hidePositions && (
          <div className={css.total} title={today.closed ? '今日盈亏' : '今日估算盈亏'}>
            今日{!today.closed && '估'} <b className={trend(today.daily)}>{signedAmount(today.daily)}</b>
          </div>
        )}
      </div>
    </main>
  );
}
