import { tradeBuckets } from '../../shared/positions';
import { priceDigits } from '../../shared/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu as AntMenu } from 'antd';
import type { MenuProps } from 'antd';
import { ArrowDownToLine, Copy, Maximize2, Minimize2, Plus, Settings2, Star, Trash2 } from 'lucide-react';
import type { DetailView, IntradayPoint, ViewState } from '../../shared/domain';
import { bollingerBands, exponentialMovingAverage, kdj, macd, movingAverage, onBalanceVolume, rsi } from '../../shared/indicators';
import { chartChange, chartTimeSeconds, displayBars, isMinutePeriod, mergeBars, periodLabel } from '../../shared/kline';
import type { Adjustment, CandleBar, ChartPeriod, ChartQuery, KlinePage } from '../../shared/kline';
import type { ChartPrefs, SubIndicatorType } from '../../shared/chart-prefs';
import type { LogicalRange, SeriesMarker, Time, UTCTimestamp } from 'lightweight-charts';
import { maColor, toChartTime } from './theme';
import type { LinePoints, PriceLineSpec, SubKind, SubSpec } from './controller';
import { ChartController } from './controller';
import { amount, minuteClock, percent, sharesText, signedAmount } from '../format';
import { act, horizontalLines, notify, show } from '../store';

const SUB_LABEL: Record<SubKind, string> = { vol: 'VOL', macd: 'MACD', kdj: 'KDJ', rsi: 'RSI', obv: 'OBV' };
const ALL_PERIODS: ChartPeriod[] = ['intraday', '1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'];
const SMALL_PERIODS: ChartPeriod[] = ['intraday', '5m', '15m', '1d', '1w'];
const subOf = (prefs: ChartPrefs): SubKind[] => prefs.subs.map(sub => sub.type);
const isDailyPlus = (period: ChartPeriod) => period === '1d' || period === '1w' || period === '1M';

function timeText(period: ChartPeriod, bar: CandleBar): string {
  if (isDailyPlus(period)) return bar.tradingDate;
  return bar.tradingDate.slice(5) + ' ' + minuteClock.format(bar.time);
}

function toTimeOf(period: ChartPeriod, bar: CandleBar): Time {
  return toChartTime(period, bar.time, bar.tradingDate);
}

function sameTime(a: Time, b: Time) {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function zipLine(period: ChartPeriod, bars: CandleBar[], values: Array<number | null>): LinePoints['data'] {
  const data: LinePoints['data'] = [];
  for (let index = 0; index < bars.length; index++) {
    const value = values[index];
    if (value == null) continue;
    data.push({ time: toTimeOf(period, bars[index]), value });
  }
  return data;
}

function zipHist(period: ChartPeriod, bars: CandleBar[], values: Array<number | null>, colorOf: (index: number) => string) {
  const data: Array<{ time: Time; value: number; color?: string }> = [];
  for (let index = 0; index < bars.length; index++) {
    const value = values[index];
    if (value == null) continue;
    data.push({ time: toTimeOf(period, bars[index]), value, color: colorOf(index) });
  }
  return data;
}

const upDownColor = (prefs: ChartPrefs, bullish: boolean) =>
  bullish ? (prefs.redUp ? '#FF6B73' : '#46C98B') : (prefs.redUp ? '#46C98B' : '#FF6B73');

function mainOverlayLines(prefs: ChartPrefs, bars: CandleBar[], period: ChartPeriod): LinePoints[] {
  if (prefs.mainIndicator === 'off' || period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);
  const lines: LinePoints[] = [];
  const push = (label: string, values: Array<number | null>, color: string) =>
    lines.push({ id: label, label, color, data: zipLine(period, bars, values) });
  if (prefs.mainIndicator === 'boll') {
    const bands = bollingerBands(closes, prefs.params.boll[0], prefs.params.boll[1]);
    push('BOLL', bands.mid, maColor(0));
    push('BOLL上', bands.upper, maColor(1));
    push('BOLL下', bands.lower, maColor(2));
    return lines;
  }
  const series = prefs.mainIndicator === 'ema' ? exponentialMovingAverage : movingAverage;
  const prefix = prefs.mainIndicator === 'ema' ? 'EMA' : 'MA';
  prefs.maPeriods.forEach((n, index) => push(prefix + n, series(closes, n), maColor(index)));
  return lines;
}

function subSpecs(prefs: ChartPrefs, bars: CandleBar[], period: ChartPeriod, kinds: SubKind[], maxCount: number): SubSpec[] {
  if (period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);
  return kinds.slice(0, maxCount).map((kind): SubSpec => {
    if (kind === 'vol') {
      const data = zipHist(period, bars, bars.map(bar => bar.volume), index =>
        upDownColor(prefs, bars[index].close >= bars[index].open));
      const lines: LinePoints[] = [];
      if (prefs.params.volMa) {
        for (const n of [5, 10]) {
          const values = movingAverage(bars.map(bar => bar.volume ?? 0), n)
            .map((value, i) => bars.slice(Math.max(0, i + 1 - n), i + 1).some(bar => bar.volume == null) ? null : value);
          lines.push({ id: 'vma' + n, label: 'VMA' + n, color: maColor(n === 5 ? 4 : 5), data: zipLine(period, bars, values) });
        }
      }
      return { kind, histograms: [{ id: 'vol', color: '#69D7AD', data }], lines, guides: [] };
    }
    if (kind === 'macd') {
      const [fast, slow, signal] = prefs.params.macd;
      const result = macd(closes, fast, slow, signal);
      return {
        kind,
        histograms: [{ id: 'hist', color: '#69D7AD', data: zipHist(period, bars, result.hist, index =>
          upDownColor(prefs, (result.hist[index] ?? 0) >= 0)) }],
        lines: [
          { id: 'dif', label: 'DIF', color: '#F6C26B', data: zipLine(period, bars, result.dif) },
          { id: 'dea', label: 'DEA', color: '#8DBBFF', data: zipLine(period, bars, result.dea) },
        ],
        guides: [{ price: 0, color: '#4A5568', label: '0' }],
      };
    }
    if (kind === 'kdj') {
      const input = bars.map(bar => ({ high: bar.high, low: bar.low, close: bar.close }));
      const result = kdj(input, prefs.params.kdj[0]);
      return {
        kind,
        histograms: [],
        lines: [
          { id: 'k', label: 'K', color: '#F6C26B', data: zipLine(period, bars, result.k) },
          { id: 'd', label: 'D', color: '#8DBBFF', data: zipLine(period, bars, result.d) },
          { id: 'j', label: 'J', color: '#C792EA', data: zipLine(period, bars, result.j) },
        ],
        guides: [{ price: 20, color: '#4A5568', label: '20' }, { price: 80, color: '#4A5568', label: '80' }],
      };
    }
    if (kind === 'rsi') {
      return {
        kind,
        histograms: [],
        lines: [{ id: 'rsi', label: 'RSI' + prefs.params.rsi, color: '#62D6AA', data: zipLine(period, bars, rsi(closes, prefs.params.rsi)) }],
        guides: [{ price: 30, color: '#4A5568', label: '30' }, { price: 70, color: '#4A5568', label: '70' }],
      };
    }
    const input = bars.map(bar => ({ high: bar.high, low: bar.low, close: bar.close, volume: bar.volume ?? undefined }));
    return {
      kind: 'obv',
      histograms: [],
      lines: [{ id: 'obv', label: 'OBV', color: '#7FD3F2', data: zipLine(period, bars, onBalanceVolume(input)) }],
      guides: [],
    };
  });
}

// 图表工作区：周期/复权工具栏 + 主副图 + 十字光标图例 + 右键菜单 + 历史分页。
// 用距末根的偏移记录缩放与滚动位置，避免补入历史数据后索引错位。
const viewports = new Map<string, { from: number; to: number }>();

interface WorkspaceProps {
  state: ViewState;
  symbol: string;
  detail: DetailView | null;
  intraday: { points: IntradayPoint[]; prevClose?: number | null; reason: string } | null;
  big?: boolean;
}

export function ChartWorkspace(props: WorkspaceProps) {
  const { mode, chartPrefs } = props.state;
  const key = [mode, props.symbol, chartPrefs.period, chartPrefs.adjustment, props.big].join(':');
  return <ChartSession key={key} {...props}/>;
}

function ChartSession({ state, symbol, detail, intraday, big = false }: WorkspaceProps) {
  const digits = priceDigits(symbol);
  const prefs = useMemo(() => state.chartPrefs, [JSON.stringify(state.chartPrefs)]);
  const period = prefs.period;
  const adjustment: Adjustment = period === 'intraday' || isMinutePeriod(period) ? 'none' : prefs.adjustment;
  const viewportKey = [state.mode, symbol, period, adjustment, state.layout].join(':');
  const restored = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ChartController | null>(null);
  const seqRef = useRef(0);
  const loadingOlder = useRef(false);
  const [page, setPage] = useState<KlinePage | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<{ time: Time; x: number; y: number; left: boolean } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; price: number | null; lineId: string | null; lineKind: 'hline' | null } | null>(null);
  const [hVersion, setHVersion] = useState(0);
  const [showLatest, setShowLatest] = useState(false);
  const quote = state.quotes[symbol];
  const snapshot = detail?.snapshot.status === 'ready' ? detail.data : null;
  const quotePrevClose = quote?.prevClose ?? snapshot?.prevClose ?? intraday?.prevClose ?? null;
  const maxSubs = big ? 3 : 1;

  // ---------- 数据获取：基础页 + 向左翻页，请求代次防乱序 ----------
  const fetchPage = useCallback(async (query: ChartQuery, mode: 'replace' | 'older') => {
    const seq = ++seqRef.current;
    setBusy(true);
    try {
      const result = await window.desktop.run({ type: 'kline-data', query });
      const next = result.klinePage ?? null;
      if (seq !== seqRef.current) return;
      if (!next) throw new Error();
      if (mode === 'older' && next.status === 'error') {
        notify(next.note || '历史数据加载失败');
        return;
      }
      setPage(prev => mode === 'older' && prev
        ? { ...next, bars: mergeBars(prev.bars, next.bars) }
        : next);
    } catch {
      if (seq === seqRef.current) notify('图表数据暂不可用，请稍后重试');
    } finally {
      if (seq === seqRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (period === 'intraday') { setPage(null); return; }
    void fetchPage({ symbol, period, adjustment, count: 250 }, 'replace');
  }, [symbol, period, adjustment, state.mode, state.chartRevision, fetchPage]);

  const pageRef = useRef(page);
  pageRef.current = page;
  const onRange = useCallback((range: LogicalRange | null, lastIndex: number) => {
    if (restored.current && range && lastIndex >= 0 && (big || window.innerWidth < 900 || state.layout === 'expanded')) {
      viewports.delete(viewportKey);
      viewports.set(viewportKey, { from: range.from - lastIndex, to: range.to - lastIndex });
      if (viewports.size > 30) viewports.delete(viewports.keys().next().value!);
    }
    // 离开最新区域时显示「回到最新」。
    setShowLatest(!!range && lastIndex >= 0 && range.to < lastIndex - 0.5);
    const current = pageRef.current;
    if (!current?.hasMore || loadingOlder.current || !range) return;
    if (range.from > 30 || !current.bars.length) return;
    loadingOlder.current = true;
    void fetchPage({ symbol, period, adjustment, count: 250, before: current.bars[0].time }, 'older')
      .finally(() => { loadingOlder.current = false; });
  }, [fetchPage, symbol, period, adjustment, viewportKey]);

  // 手动刷新：分时走详情刷新，其余周期直接重发当前查询（force 绕过缓存新鲜度）。
  const refresh = useCallback(() => {
    if (period === 'intraday') void act({ type: 'detail-refresh' });
    else void fetchPage({ symbol, period, adjustment, count: 250, refresh: true }, 'replace');
  }, [fetchPage, period, adjustment, symbol]);

  // ---------- 控制器生命周期 ----------
  const onRangeRef = useRef(onRange);
  onRangeRef.current = onRange;
  const bigRef = useRef(big);
  bigRef.current = big;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const instance = new ChartController(container, state.chartPrefs, !big, {
      onLegend: params => {
        if (!params?.point || params.time == null) return setHover(null);
        const x = params.point.x + instance.chart.priceScale('left').width();
        const y = params.paneIndex ? instance.chart.panes()[0].getHeight() : params.point.y;
        setHover({ time: params.time, x, y, left: x > container.clientWidth / 2 });
      },
      onRange: (range, lastIndex) => onRangeRef.current(range, lastIndex),
      onContext: info => setMenu(info.price == null && !info.lineId ? null : info),
      onHLineDrag: (id, price) => {
        horizontalLines.set(symbol, (horizontalLines.get(symbol) ?? [])
          .map(line => line.id === id ? { ...line, price } : line));
        setHVersion(value => value + 1);
      },
      onPlotDoubleClick: () => void act({ type: 'window-layout', layout: bigRef.current ? 'compact' : 'chart' }),
    }, digits);
    controllerRef.current = instance;
    return () => { seqRef.current++; instance.remove(); controllerRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, big]);

  useEffect(() => {
    controllerRef.current?.applyPrefs(prefs, !big);
  }, [prefs, big]);

  const tick = state.chartTick;
  const tickForming = useMemo(() => {
    if (!prefs.formingBar || adjustment === 'backward' || !tick?.forming ||
        tick.symbol !== symbol || tick.period !== period || tick.adjustment !== adjustment) return null;
    return period === '1d' ? { ...tick.forming, prevClose: quotePrevClose } : tick.forming;
  }, [tick?.seq, prefs.formingBar, quotePrevClose, period, adjustment, symbol]);
  const previous = useRef<CandleBar | null>(null);
  useEffect(() => {
    const bar = previous.current;
    if (bar && tickForming && bar.time < tickForming.time) {
      setPage(old => old && old.bars.length && old.bars.at(-1)!.time < bar.time
        ? { ...old, bars: [...old.bars, { ...bar, completed: true }] } : old);
    }
    previous.current = tickForming;
  }, [tickForming]);
  const bars = useMemo(() => displayBars(page?.bars ?? [], tickForming), [page, tickForming]);
  const points = useMemo(() => {
    const bySecond = new Map<number, IntradayPoint>();
    if (period === 'intraday') {
      for (const point of intraday?.points ?? []) bySecond.set(Math.floor(point.t / 1000), point);
    }
    return [...bySecond.values()].sort((a, b) => a.t - b.t);
  }, [period === 'intraday' ? intraday?.points : null]);
  const pointTime = (t: number) => Math.floor(chartTimeSeconds(t) / 1000) as UTCTimestamp;
  const trades = state.hidePositions ? undefined : state.positions.find(book => book.symbol === symbol)?.trades;
  const buckets = useMemo(() => tradeBuckets(trades ?? [], period, period === 'intraday'
    ? points.map(point => point.t) : bars.map(bar => bar.time)), [trades, period, points, bars]);
  const overlayLines = useMemo<LinePoints[]>(() => {
    if (period !== 'intraday') return mainOverlayLines(prefs, bars, period);
    const data = points.flatMap(p => p.average == null ? [] : [{ time: pointTime(p.t), value: p.average }]);
    return data.length ? [{ id: 'average', label: '均价', color: '#F6C26B', data }] : [];
  }, [prefs, bars, period, points]);
  const subLines = useMemo<SubSpec[]>(() => {
    if (period !== 'intraday') return subSpecs(prefs, bars, period, subOf(prefs), maxSubs);
    const data = points.flatMap((p, i) => p.volume == null ? [] : [{
      time: pointTime(p.t), value: p.volume, color: upDownColor(prefs, p.p >= (points[i - 1]?.p ?? p.p)),
    }]);
    return data.length ? [{ kind: 'vol', histograms: [{ id: 'vol', color: '#69D7AD', data }], lines: [], guides: [] }] : [];
  }, [prefs, bars, period, points, maxSubs]);
  const reference = adjustment === 'backward' || !quotePrevClose || quotePrevClose <= 0 ? null : quotePrevClose;
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (period === 'intraday') controller.renderIntraday(points, reference, prefs);
    else controller.renderCandles(period, bars, reference, prefs);
    controller.setOverlays(overlayLines);
    controller.setSubs(subLines);
    if (bars.length && !restored.current) {
      const saved = viewports.get(viewportKey);
      const lastIndex = bars.length - 1;
      restored.current = true;
      if (saved && saved.to + lastIndex >= 0) {
        controller.chart.timeScale().setVisibleLogicalRange({ from: saved.from + lastIndex, to: saved.to + lastIndex });
      }
    }
  }, [period, adjustment, points, reference, prefs, bars, overlayLines, subLines]);

  useEffect(() => {
    const markers: SeriesMarker<Time>[] = [];
    const times = period === 'intraday' ? points.map(p => p.t) : bars.map(b => b.time);
    times.forEach((time, index) => {
      const bucket = buckets.get(time);
      if (!bucket) return;
      const slot = period === 'intraday' ? pointTime(time) : toTimeOf(period, bars[index]);
      if (bucket.buy) markers.push({ time: slot, position: 'belowBar', shape: 'arrowUp', color: '#FF818B', text: 'B' });
      if (bucket.sell) markers.push({ time: slot, position: 'aboveBar', shape: 'arrowDown', color: '#50D6A0', text: 'S' });
    });
    controllerRef.current?.setTradeMarkers(markers);
  }, [buckets, period, points, bars]);

  const currentPrice = adjustment === 'backward' ? null : quote?.price ?? snapshot?.last ?? null;
  useEffect(() => {
    if (currentPrice != null) controllerRef.current?.setQuotePrice(currentPrice, reference);
  }, [currentPrice, reference, bars, points, prefs]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setHLines((horizontalLines.get(symbol) ?? []).map(line => ({
      id: line.id, price: line.price, color: '#8A94A6',
      label: '线 ¥' + line.price.toFixed(digits), dashed: false, axisLabel: false,
    })));
  }, [hVersion, symbol, !!page]);

  const selectedTime = prefs.crosshair ? hover?.time : undefined;
  const barIndex = selectedTime == null ? bars.length - 1
    : bars.findIndex(bar => sameTime(toTimeOf(period, bar), selectedTime));
  const currentBar = bars[barIndex];
  const currentPoint = selectedTime == null ? null : points.find(point => pointTime(point.t) === selectedTime);
  const bucket = buckets.get(currentPoint?.t ?? currentBar?.time ?? -1);
  const hoverPrice = currentBar?.close ?? currentPoint?.p;
  const base = currentBar
    ? (period === '1d' ? currentBar.prevClose : bars[barIndex - 1]?.close ?? currentBar.prevClose)
    : reference;
  const currentChange = hoverPrice == null ? null : chartChange(hoverPrice, base);
  const changeColor = !currentChange?.delta ? undefined : upDownColor(prefs, currentChange.delta > 0);
  const target = selectedTime ?? (currentBar ? toTimeOf(period, currentBar) : points.length ? pointTime(points.at(-1)!.t) : null);
  function legendValue(data: LinePoints['data'], volume = false) {
    const point = target == null ? undefined : data.find(item => sameTime(item.time, target));
    return !point ? '—' : volume ? sharesText(point.value) : point.value.toFixed(digits);
  }
  const legendOverlay = overlayLines.map(line => ({ ...line, value: legendValue(line.data) }));
  const legendSub = subLines.flatMap(spec => [
    ...spec.histograms.map(hist => ({ label: SUB_LABEL[spec.kind], color: '#A9B2C1', value: legendValue(hist.data, spec.kind === 'vol') })),
    ...spec.lines.map(line => ({ label: line.label, color: line.color, value: legendValue(line.data, spec.kind === 'vol' || spec.kind === 'obv') })),
  ]);

  // ---------- 右键菜单 ----------
  const closeMenu = () => setMenu(null);
  useEffect(() => {
    if (!menu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      closeMenu();
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [menu]);

  const toggleHLine = (price: number) => {
    const lines = horizontalLines.get(symbol) ?? [];
    const existing = lines.find(line => Math.abs(line.price - price) < 1e-9);
    horizontalLines.set(symbol, existing
      ? lines.filter(line => line.id !== existing.id)
      : [...lines, { id: 'h:' + Date.now() + ':' + lines.length, price }]);
    setHVersion(value => value + 1);
  };

  const menuProps: MenuProps = {
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      closeMenu();
      const price = menu?.price ?? 0;
      switch (key) {
        case 'hline': if (price > 0) toggleHLine(price); break;
        case 'copy':
          void navigator.clipboard.writeText(price.toFixed(digits))
            .then(() => notify('已复制价格 ' + price.toFixed(digits)))
            .catch(() => notify('复制失败'));
          break;
        case 'latest': controllerRef.current?.goRealtime(); break;
        case 'reset': controllerRef.current?.resetScale(); break;
        case 'big': void act({ type: 'window-layout', layout: big ? 'compact' : 'chart' }); break;
        case 'settings': show({ kind: 'chart-settings' }); break;
        case 'delete-hline':
          horizontalLines.set(symbol, (horizontalLines.get(symbol) ?? []).filter(line => line.id !== menu?.lineId));
          setHVersion(value => value + 1);
          break;
      }
    },
    items: menu?.lineKind === 'hline' ? [
      { key: 'delete-hline', danger: true, label: <span className="menu-row"><Trash2 size={13}/>删除水平线</span> },
    ] : [
      { key: 'hline', disabled: !menu?.price, label: <span className="menu-row"><Plus size={13}/>添加/移除水平线</span> },
      { key: 'copy', disabled: !menu?.price, label: <span className="menu-row"><Copy size={13}/>复制价格</span> },
      { type: 'divider' },
      { key: 'latest', label: <span className="menu-row"><ArrowDownToLine size={13}/>回到最新</span> },
      { key: 'reset', label: '重置视图' },
      { type: 'divider' },
      { key: 'big', label: <span className="menu-row">{big ? <Minimize2 size={13}/> : <Maximize2 size={13}/>}{big ? '退出大图' : '放大图表'}</span> },
      { key: 'settings', label: <span className="menu-row"><Settings2 size={13}/>图表设置</span> },
    ],
  };

  const periods = big ? ALL_PERIODS : SMALL_PERIODS;
  const morePeriods = ALL_PERIODS.filter(key => !periods.includes(key));
  const noteParts = [page?.note ?? (period === 'intraday' ? intraday?.reason || '分时' : '')];
  if (period !== 'intraday' && prefs.formingBar && tickForming) noteParts.push('形成中K线参与计算');
  if (reference != null && reference > 0) noteParts.push('右轴较昨收');
  if (busy) noteParts.push('加载中…');

  const subKinds = subOf(prefs).slice(0, maxSubs);

  return <div className={'chart-workspace' + (big ? ' big' : '')}>
    <div className="chart-toolbar">
      {periods.map(key =>
        <button key={key} className={'period-tab' + (period === key ? ' active' : '')}
          onClick={() => void act({ type: 'chart-prefs', patch: { period: key } })}>{periodLabel[key]}</button>)}
      {!big && <MoreMenu period={period} options={morePeriods} onPick={key => void act({ type: 'chart-prefs', patch: { period: key } })}
        adjustment={period !== 'intraday' && !isMinutePeriod(period) ? adjustment : null}
        onAdjust={value => void act({ type: 'chart-prefs', patch: { adjustment: value } })}
        onRefresh={refresh}
        onSettings={() => show({ kind: 'chart-settings' })}
        onToggleBig={() => void act({ type: 'window-layout', layout: 'chart' })}/>}
      {big && period !== 'intraday' && !isMinutePeriod(period) && <div className="seg">
        {(['none', 'forward', 'backward'] as const).map(value =>
          <button key={value} className={'period-tab' + (adjustment === value ? ' active' : '')}
            onClick={() => void act({ type: 'chart-prefs', patch: { adjustment: value } })}>
            {value === 'none' ? '不复权' : value === 'forward' ? '前复权' : '后复权'}</button>)}
      </div>}
      <span className="flex-spacer"/>
      {big && <button className="period-tab" onClick={refresh}>刷新</button>}
      {big && <button className="period-tab" title="图表设置" onClick={() => show({ kind: 'chart-settings' })}><Settings2 size={12}/></button>}
      {big && <button className="period-tab" title="退出大图 Esc" onClick={() => void act({ type: 'window-layout', layout: 'compact' })}><Minimize2 size={12}/></button>}
    </div>
    {legendOverlay.length > 0 && <div className="chart-legend">
      {legendOverlay.map(item => <span key={item.label} style={{ color: item.color }}>{item.label} {item.value}</span>)}
    </div>}
    <div className="chart-plot">
      {big && bars.length > 0 && <div className="chart-legend">
        {currentBar ? <>
          <span className="legend-time">{timeText(period, currentBar)}</span>
          <span>开 <b>{currentBar.open.toFixed(digits)}</b></span>
          <span>高 <b>{currentBar.high.toFixed(digits)}</b></span>
          <span>低 <b>{currentBar.low.toFixed(digits)}</b></span>
          <span>收 <b style={{ color: changeColor }}>{currentBar.close.toFixed(digits)}</b></span>
          {currentChange && <span className={currentChange.delta < 0 ? 'down' : 'up'}>
            {signedAmount(currentChange.delta, symbol)} {percent(currentChange.pct)}</span>}
          <span>量 <b>{sharesText(currentBar.volume)}</b></span>
        </> : <span>—</span>}
      </div>}
      <div className="chart-frame">
        {prefs.crosshair && hover && hoverPrice != null && !menu &&
          <div className={bucket ? 'chart-readout with-trades' : 'chart-readout'} role="tooltip" style={{
            left: hover.left ? undefined : 'min(' + (hover.x + 10) + 'px, 100% - var(--bubble-width))',
            right: hover.left ? 'min(100% - ' + (hover.x - 10) + 'px, 100% - var(--bubble-width))' : undefined,
            top: 'clamp(3px, ' + (hover.y - 32) + 'px, 100% - var(--bubble-height) - 3px)',
          }}>
            <span className="readout-time">{currentBar ? timeText(period, currentBar) : currentPoint && minuteClock.format(currentPoint.t)}</span>
            <span>{currentBar?.completed ? '收盘' : '价格'}<b>{hoverPrice.toFixed(digits)}</b></span>
            <span>{period === 'intraday' || period === '1d' ? '涨跌幅' : '较前柱'}<b style={{ color: changeColor }}>{percent(currentChange?.pct ?? null)}</b></span>
            {bucket?.buy && <span>买 {bucket.buy.quantity} 股<b>{amount(bucket.buy.cash / bucket.buy.quantity, symbol)}</b></span>}
            {bucket?.sell && <span>卖 {bucket.sell.quantity} 股<b>{amount(bucket.sell.cash / bucket.sell.quantity, symbol)}</b></span>}
          </div>}
        <div className="chart-panes" ref={containerRef} tabIndex={0} aria-label="K线图表"
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') { event.preventDefault(); controllerRef.current?.shiftVisible(-1); }
            if (event.key === 'ArrowRight') { event.preventDefault(); controllerRef.current?.shiftVisible(1); }
          }}/>
      </div>
    </div>
    {legendSub.length > 0 && <div className="chart-legend">
      {legendSub.map(item => <span key={item.label} style={{ color: item.color }}>{item.label} {item.value}</span>)}
    </div>}
    {period !== 'intraday' && <div className="chart-subbar">
      {(['vol', 'macd', 'kdj', 'rsi', 'obv'] as SubKind[]).map(kind => {
        const active = subKinds.includes(kind);
        // 点击即切换：已显示则关闭；未显示且副图满员时替换最后一个。
        const next: SubIndicatorType[] = active
          ? subKinds.filter(item => item !== kind)
          : subKinds.length >= maxSubs
            ? [...subKinds.slice(0, maxSubs - 1), kind]
            : [...subKinds, kind];
        return <button key={kind} className={'period-tab' + (active ? ' active' : '')}
          title={active ? '关闭 ' + SUB_LABEL[kind] : '切换到 ' + SUB_LABEL[kind]}
          onClick={() => void act({ type: 'chart-prefs', patch: { subs: next.map(type => ({ type })) } })}>{SUB_LABEL[kind]}</button>;
      })}
      <span className="flex-spacer"/>
      <button className="period-tab" hidden={!showLatest} onClick={() => controllerRef.current?.goRealtime()}>回到最新 →</button>
    </div>}
    <div className="chart-note">
      {!big && selectedTime != null && currentBar
        ? <span>开 {currentBar.open.toFixed(digits)}　高 {currentBar.high.toFixed(digits)}　低 {currentBar.low.toFixed(digits)}
          {currentBar.volume != null && '　量 ' + sharesText(currentBar.volume)}</span>
        : <span>{noteParts.filter(Boolean).join(' · ')}</span>}
    </div>
    {period === 'intraday' && !intraday?.points.length && <div className="chart-empty">暂无走势</div>}
    {period !== 'intraday' && !page?.bars.length && !!page &&
      <div className="chart-empty">{page.status === 'denied' ? 'K线数据权限不足' : page.status === 'error' ? page.note : '暂无K线数据'}</div>}
    {menu && <div className="menu-mask" onClick={closeMenu} onContextMenu={event => { event.preventDefault(); closeMenu(); }}/>}
    {menu && <div className="chart-menu"
      style={{ left: Math.max(4, Math.min(menu.x + 8, window.innerWidth - 196)), top: Math.max(4, Math.min(menu.y + 6, window.innerHeight - 330)) }}>
      <AntMenu theme="dark" mode="inline" selectable={false} items={menuProps.items} onClick={menuProps.onClick} style={{ border: 0, background: 'transparent' }}/>
    </div>}
  </div>;
}

function MoreMenu({ period, options, onPick, adjustment, onAdjust, onRefresh, onSettings, onToggleBig }: {
  period: ChartPeriod;
  options: ChartPeriod[];
  onPick: (period: ChartPeriod) => void;
  adjustment: Adjustment | null;
  onAdjust: (value: Adjustment) => void;
  onRefresh: () => void;
  onSettings: () => void;
  onToggleBig: () => void;
}) {
  const [open, setOpen] = useState(false);
  const items: MenuProps['items'] = [
    ...options.map(key => ({
      key,
      label: periodLabel[key] + (period === key ? ' ✓' : ''),
    })),
    ...(adjustment != null ? [
      { type: 'divider' as const },
      { key: 'adj-none', label: (adjustment === 'none' ? '● ' : '') + '不复权' },
      { key: 'adj-forward', label: (adjustment === 'forward' ? '● ' : '') + '前复权' },
      { key: 'adj-backward', label: (adjustment === 'backward' ? '● ' : '') + '后复权' },
    ] : []),
    { type: 'divider' as const },
    { key: 'refresh', label: <span className="menu-row"><ArrowDownToLine size={12}/>刷新当前周期</span> },
    { key: 'settings', label: <span className="menu-row"><Settings2 size={12}/>图表设置</span> },
    { key: 'big', label: <span className="menu-row"><Maximize2 size={12}/>放大图表</span> },
  ];
  return <span className="dropdown-anchor">
    <button className="period-tab" aria-expanded={open} onClick={() => setOpen(value => !value)}>⋯</button>
    {open && <>
      <div className="menu-mask" onClick={() => setOpen(false)}/>
      <div className="chart-menu" style={{ right: 6, top: 32, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto' }}>
        <AntMenu theme="dark" mode="inline" selectable={false} items={items} style={{ border: 0, background: 'transparent' }}
          onClick={({ key, domEvent }) => {
            domEvent.stopPropagation();
            setOpen(false);
            if (key === 'adj-none' || key === 'adj-forward' || key === 'adj-backward') {
              onAdjust(key === 'adj-none' ? 'none' : key === 'adj-forward' ? 'forward' : 'backward');
              return;
            }
            if (key === 'refresh') { onRefresh(); return; }
            if (key === 'settings') { onSettings(); return; }
            if (key === 'big') { onToggleBig(); return; }
            onPick(key as ChartPeriod);
          }}/>
      </div>
    </>}
  </span>;
}
