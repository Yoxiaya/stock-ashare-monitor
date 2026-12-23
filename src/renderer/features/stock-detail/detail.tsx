import { useState, useLayoutEffect, useMemo, useRef } from 'react';
import { ChevronLeft, Maximize2, RefreshCw, Star } from 'lucide-react';
import { chinaClock, quoteChangeAmount, quoteValue } from '../../../shared/domain';
import type { DetailSnapshotData, IntradaySeries, Quote, ViewState } from '../../../shared/domain';
import {
  amount,
  fullTime,
  int,
  money,
  percent,
  plainPct,
  ratioText,
  sharesText,
  signedAmount,
  status,
  trend,
  yuanText,
} from '../../format';
import { ChartWorkspace } from '../chart/workspace';
import { act, pin, update, useUi } from '../../store/store';

const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    char =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  );

interface OvItem {
  label: string;
  display: string;
  title?: string;
  cls?: string;
}

// 概览分组（量价/活跃度/盘口/估值/规模/阶段表现），沿用快照解析结果与单位口径。
function overviewGroupsHtml(data: DetailSnapshotData | null): string {
  if (!data) return '';
  const upDown = (value: number | null) => (value == null || value === 0 ? '' : value > 0 ? 'up' : 'down');
  const item = ({ label, display, title, cls }: OvItem) =>
    '<div class="ov-item"><span>' +
    escape(label) +
    '</span><strong' +
    (cls ? ' class="' + cls + '"' : '') +
    (title ? ' title="' + escape(title) + '"' : '') +
    '>' +
    escape(display) +
    '</strong></div>';
  const priceItem = (label: string, value: number | null): OvItem => ({
    label,
    display: value == null ? '—' : value.toFixed(2),
    title: value == null ? undefined : '¥' + money.format(value),
  });
  const group = (title: string, items: OvItem[]) =>
    '<section class="ov-group"><h3>' +
    escape(title) +
    '</h3><div class="ov-grid">' +
    items.map(item).join('') +
    '</div></section>';
  return [
    group('量价', [
      {
        label: '成交量',
        display: sharesText(data.volume),
        title: data.volume == null ? undefined : int.format(Math.round(data.volume)) + ' 股',
      },
      {
        label: '成交额',
        display: yuanText(data.turnover),
        title: data.turnover == null ? undefined : '¥' + money.format(data.turnover),
      },
      priceItem('成交均价', data.avgPrice),
    ]),
    group('活跃度', [
      { label: '换手率', display: plainPct(data.turnoverRate) },
      { label: '振幅', display: plainPct(data.amplitude) },
      { label: '量比', display: ratioText(data.volumeRatio) },
    ]),
    group('盘口 · 一档', [
      priceItem('买一价', data.bidPrice),
      priceItem('卖一价', data.askPrice),
      { label: '委比', display: percent(data.bidAskRatio), cls: upDown(data.bidAskRatio) },
    ]),
    group('估值', [
      { label: '市盈率（静）', display: ratioText(data.pe) },
      { label: '市盈率 TTM', display: ratioText(data.peTtm) },
      { label: '市净率', display: ratioText(data.pb) },
      { label: '股息率 TTM', display: plainPct(data.dividendTtm) },
    ]),
    group('规模', [
      {
        label: '总市值',
        display: yuanText(data.totalMarketVal),
        title: data.totalMarketVal == null ? undefined : '¥' + money.format(data.totalMarketVal),
      },
      {
        label: '流通市值',
        display: yuanText(data.circularMarketVal),
        title: data.circularMarketVal == null ? undefined : '¥' + money.format(data.circularMarketVal),
      },
      {
        label: '总股本',
        display: sharesText(data.issuedShares),
        title: data.issuedShares == null ? undefined : int.format(Math.round(data.issuedShares)) + ' 股',
      },
      {
        label: '流通股本',
        display: sharesText(data.outstandingShares),
        title:
          data.outstandingShares == null ? undefined : int.format(Math.round(data.outstandingShares)) + ' 股',
      },
    ]),
    group('阶段表现 · 按快照基准价', [
      { label: '5日涨跌幅', display: percent(data.change5), cls: upDown(data.change5) },
      { label: '20日涨跌幅', display: percent(data.change20), cls: upDown(data.change20) },
      { label: '60日涨跌幅', display: percent(data.change60), cls: upDown(data.change60) },
    ]),
  ].join('');
}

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

// 分时数据按需经 run 取回（批量数据不进 ViewState）；无分时时回退「最近报价」并标注原因。
export function useIntraday(
  state: ViewState,
  symbol: string,
): { points: IntradaySeries['points']; reason: string; prevClose?: number | null } {
  const detail = state.detail && state.detail.symbol === symbol ? state.detail : null;
  const cache = useRef<{ key: string; series: IntradaySeries | null }>({ key: '', series: null });
  const [, bump] = useState(0);
  const intradayKey = detail
    ? detail.symbol +
      '|' +
      detail.intraday.status +
      '|' +
      detail.intraday.at +
      '|' +
      detail.intraday.fetchedAt
    : 'none';
  const ready = detail?.intraday.status === 'ready';
  useLayoutEffect(() => {
    if (!ready || cache.current.key === intradayKey) return;
    const wanted = intradayKey;
    let active = true;
    void window.desktop
      .run({ type: 'detail-chart', resource: 'intraday' })
      .then(result => {
        if (!active) return;
        cache.current = { key: wanted, series: result.intraday ?? null };
        bump(value => value + 1);
      })
      .catch(() => {
        if (active) cache.current.key = '';
      });
    return () => {
      active = false;
    };
  }, [intradayKey, ready]);
  if (cache.current.key === intradayKey && cache.current.series?.points.length) {
    return { points: cache.current.series.points, prevClose: cache.current.series.prevClose, reason: '' };
  }
  const fallback = state.series[symbol] ?? [];
  if (fallback.length > 1) {
    return {
      points: fallback,
      reason: detail?.intraday.note || '分时暂不可用 · 显示最近报价',
    };
  }
  return { points: [], reason: detail?.intraday.note || '分时加载中' };
}

export function Detail({ state, symbol }: { state: ViewState; symbol: string }) {
  const { origin } = useUi();
  const root = useRef<HTMLElement>(null);
  const detail = state.detail && state.detail.symbol === symbol ? state.detail : null;
  const quote = state.quotes[symbol];
  const snap = detail && detail.snapshot.status === 'ready' ? detail.data : null;
  const intraday = useIntraday(state, symbol);
  const intradayKey = detail
    ? detail.symbol +
      '|' +
      detail.intraday.status +
      '|' +
      detail.intraday.at +
      '|' +
      detail.intraday.fetchedAt
    : 'none';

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
  const groupsKey = detail ? intradayKey + '|' + (snap ? 'd' : '') : 'none';
  const groupsHtml = useMemo(() => overviewGroupsHtml(snap), [groupsKey]); // eslint-disable-line react-hooks/exhaustive-deps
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
          className="text-button compact-only"
          onClick={() => update({ view: origin })}
        >
          <ChevronLeft size={14} />
          {origin === 'groups' ? '分组' : origin === 'positions' ? '持仓' : '自选'}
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
      <div id="overview-groups" dangerouslySetInnerHTML={{ __html: groupsHtml }} />
    </section>
  );
}
