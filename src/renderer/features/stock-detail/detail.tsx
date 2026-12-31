import { useRef } from 'react';
import { ChevronLeft, Maximize2, RefreshCw, Star } from 'lucide-react';
import { chinaClock, quoteChangeAmount, quoteValue } from '@/shared/domain';
import type { DetailSnapshotData, Quote, ViewState } from '@/shared/domain';
import { amount, fullTime, percent, signedAmount, status, trend } from '@/renderer/format';
import { ChartWorkspace } from '@/renderer/features/chart/ChartWorkspace';
import { act, pin, update, useUi } from '@/renderer/store/store';
import { useIntraday } from './useIntraday';
import { OverviewGroups } from './OverviewGroups';
// 基础行情优先用实时报价，仅缺项用同一交易日的快照补齐。
function mergedBasics(quote: Quote | undefined, data: DetailSnapshotData | null) {
  const sameDay = !!(
    quote &&
    data &&
    data.updateTime > 0 &&
    chinaClock(quote.at).date === chinaClock(data.updateTime).date
  );
  const pick = (q: number | null | undefined, s: number | null) =>
    typeof q === 'number' && q > 0 ? q : sameDay ? s : null;
  return {
    open: pick(quote?.open, data?.open ?? null),
    prevClose: pick(quote?.prevClose, data?.prevClose ?? null),
    high: pick(quote?.high, data?.high ?? null),
    low: pick(quote?.low, data?.low ?? null),
  };
}

export function Detail({ state, symbol }: { state: ViewState; symbol: string }) {
  const { origin } = useUi();
  const root = useRef<HTMLElement>(null);
  const detail = state.detail && state.detail.symbol === symbol ? state.detail : null;
  const quote = state.quotes[symbol];
  const snap = detail && detail.snapshot.status === 'ready' ? detail.data : null;
  const intraday = useIntraday(state, symbol);
  const stock = state.stocks.find(item => item.symbol === symbol);
  const delta = quote
    ? quoteChangeAmount(quote)
    : snap?.last != null && snap.prevClose
      ? Math.round((snap.last - snap.prevClose) * 1e6) / 1e6
      : null;
  const change = quote
    ? quoteValue(quote, 'change')
    : delta != null && snap?.prevClose
      ? (delta / snap.prevClose) * 100
      : null;
  const basics = mergedBasics(quote, snap);
  const notes: string[] = [];
  if (snap) notes.push('快照 ' + fullTime(snap.updateTime));
  if (detail?.snapshot.note) notes.push(detail.snapshot.note);
  if (detail?.snapshot.status === 'denied') notes.push('可点刷新重试');
  if (!detail) notes.push(symbol ? '正在加载详情…' : '请选择自选查看行情详情');

  void root;
  return (
    <section ref={root} id="detail-view" aria-label="股票行情">
      <div className="detail-actions">
        <button
          id="back-to-watch"
          className={origin === 'trend' ? 'text-button' : 'text-button compact-only'}
          onClick={() => update({ view: origin })}
        >
          <ChevronLeft size={14} />
          {origin === 'trend'
            ? '走势'
            : origin === 'groups'
              ? '分组'
              : origin === 'positions'
                ? '持仓'
                : '自选'}
        </button>
        <button className="text-button" disabled={!stock} onClick={() => pin(state, symbol)}>
          <Star size={13} fill={stock?.pinned ? 'currentColor' : 'none'} />
          {stock?.pinned ? '取消关注' : '加入自选'}
        </button>
        <button
          className="text-button"
          title="放大图表"
          disabled={!stock}
          onClick={() => void act({ type: 'window-layout', layout: 'chart' })}
        >
          <Maximize2 size={13} />
        </button>
      </div>
      <div className="focus-head">
        <div>
          <div className="selected">
            <h2 id="focus-title">{stock?.name || symbol || '股票行情'}</h2>
            <span className="tag">{symbol}</span>
          </div>
          <div className="price-line">
            <span id="focus-price">{amount(quote?.price ?? snap?.last, symbol)}</span>
            <div className="price-change">
              <span id="focus-amount" className={trend(delta)}>
                {signedAmount(delta, symbol)}
              </span>
              <span className={trend(change)}>{percent(change)}</span>
            </div>
          </div>
        </div>
        <div className="focus-meta">
          <span>
            {!stock ? '请添加自选' : !quote && snap?.last != null ? '快照' : status(state, symbol, quote)}
          </span>
          <span>{fullTime(quote?.at || snap?.updateTime || 0)}</span>
        </div>
      </div>
      <ChartWorkspace state={state} symbol={symbol} detail={detail} intraday={intraday} />
      <div className="quote-stats" id="quote-stats">
        {[
          ['今开', basics.open],
          ['昨收', basics.prevClose],
          ['最高', basics.high],
          ['最低', basics.low],
        ].map(([label, value]) => (
          <div className="quote-stat" key={label as string}>
            <span>{label}</span>
            <strong>{amount(value as number | null, symbol)}</strong>
          </div>
        ))}
      </div>
      <div className="detail-note">
        <span id="overview-note">{notes.join(' · ')}</span>
        <button type="button" className="text-button" onClick={() => void act({ type: 'detail-refresh' })}>
          <RefreshCw size={12} />
          刷新
        </button>
      </div>
      <div id="overview-groups">
        <OverviewGroups data={snap} />
      </div>
    </section>
  );
}
