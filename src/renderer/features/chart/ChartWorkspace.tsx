import { useMarkerActions } from './hooks/useMarkerActions';
import { MarkerDialog } from './components/MarkerDialog';
import { MarkerPlacement } from './components/MarkerPlacement';
import { MeasureLegend } from './components/RangeMeasure';
import { useMeasurement } from './hooks/useMeasurement';
import { currentCost, compareCost } from './utils/cost';
import { historicalCosts } from '@/shared/domain/portfolio/cost-history';
import type { ChartSeries } from './types';
import { priceDigits } from '@/shared/domain';
import { useHistoricalIntraday } from './hooks/useHistoricalIntraday';
import { useMemo } from 'react';
import type { DetailView, IntradayPoint, ViewState } from '@/shared/domain';
import { isMinutePeriod } from '@/shared/kline';
import type { Adjustment, ChartPeriod } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { sharesText } from '@/renderer/format';
import { ChartContextMenu } from '@/renderer/features/chart/components/ChartContextMenu';
import { ChartToolbar } from '@/renderer/features/chart/components/ChartToolbar';
import { ChartLegend } from '@/renderer/features/chart/components/ChartLegend';
import { IndicatorBar } from '@/renderer/features/chart/components/IndicatorBar';
import { useChartData } from '@/renderer/features/chart/hooks/useChartData';
import { useChartIndicators } from '@/renderer/features/chart/hooks/useChartIndicators';
import { useChartInstance } from '@/renderer/features/chart/hooks/useChartInstance';
import { useChartRender } from '@/renderer/features/chart/hooks/useChartRender';
import { selectReadout } from '@/renderer/features/chart/utils/readout';

import { ChartCanvas } from '@/renderer/features/chart/components/ChartCanvas';
import { useRangePrefetch, useChartViewport } from '@/renderer/features/chart/hooks/useChartViewport';
import { useChartMarkers } from '@/renderer/features/chart/hooks/useChartMarkers';
const LARGE_SUBCHART_LIMIT = 3;
const COMPACT_SUBCHART_LIMIT = 1;
interface WorkspaceProps {
  state: ViewState;
  symbol: string;
  detail: DetailView | null;
  intraday: { points: IntradayPoint[]; prevClose?: number | null; reason: string } | null;
  big?: boolean;
}

export function ChartWorkspace(props: WorkspaceProps) {
  const { mode, chartPrefs } = props.state;
  const remembered = props.state.layout === 'compact' ? undefined : props.state.symbolPeriods?.[props.symbol];
  const period = remembered ?? chartPrefs.period;
  const dynamic =
    props.state.layout !== 'compact' &&
    !props.state.hidePositions &&
    chartPrefs.costLine &&
    chartPrefs.historicalCost &&
    props.state.positions.some(book => book.symbol === props.symbol && book.trades.length);
  const key = [mode, props.symbol, period, chartPrefs.adjustment, props.state.layout, dynamic].join(':');
  return <ChartView key={key} {...props} dynamic={dynamic} selectedPeriod={period} />;
}

type ViewProps = WorkspaceProps & { selectedPeriod: ChartPeriod; dynamic: boolean };
interface SessionProps extends ViewProps {
  history: ReturnType<typeof useHistoricalIntraday>;
}

function ChartView(props: ViewProps) {
  const history = useHistoricalIntraday(props.symbol);
  if (!history.date) return <ChartSession {...props} history={history} />;
  const { series, date } = history;
  const intraday = {
    points: series?.points ?? [],
    prevClose: series?.prevClose,
    reason: '1 分钟线还原 · 不复权',
  };
  return <ChartSession key={date} {...props} history={history} intraday={intraday} />;
}

function useChartInputs({
  state,
  symbol,
  detail,
  intraday,
  history,
  selectedPeriod,
  dynamic,
  big = false,
}: SessionProps) {
  const digits = priceDigits(symbol);
  // 每次 IPC 都会复制配置，内容不变时复用图表设置，避免频繁重绘。
  const prefsKey = JSON.stringify({
    ...state.chartPrefs,
    period: history.date ? 'intraday' : selectedPeriod,
  });
  const prefs = useMemo<ChartPrefs>(() => JSON.parse(prefsKey), [prefsKey]);
  const period = prefs.period;
  const adjustment: Adjustment =
    dynamic || period === 'intraday' || isMinutePeriod(period) ? 'none' : prefs.adjustment;
  const quote = history.date ? undefined : state.quotes[symbol];
  const snapshot = !history.date && detail?.snapshot.status === 'ready' ? detail.data : null;
  const quotePrevClose = quote?.prevClose ?? snapshot?.prevClose ?? intraday?.prevClose ?? null;
  const maxSubs = big ? LARGE_SUBCHART_LIMIT : COMPACT_SUBCHART_LIMIT;
  const trades = state.hidePositions
    ? undefined
    : state.positions.find(book => book.symbol === symbol)?.trades;
  const cost = useMemo(() => (prefs.costLine ? currentCost(trades) : null), [trades, prefs.costLine]);
  const reference =
    adjustment === 'backward' || !quotePrevClose || quotePrevClose <= 0 ? null : quotePrevClose;
  const currentPrice = adjustment === 'backward' ? null : (quote?.price ?? snapshot?.last ?? null);

  return {
    digits,
    prefs,
    period,
    adjustment,
    quotePrevClose,
    maxSubs,
    trades: prefs.tradeMarkers ? trades : undefined,
    historyTrades: dynamic ? trades : undefined,
    reference,
    currentPrice,
    cost,
  };
}
function referenceLines(props: SessionProps, inputs: ReturnType<typeof useChartInputs>, series: ChartSeries) {
  const { state, symbol } = props;
  const { period, currentPrice, prefs, reference, digits } = inputs;
  const lastPoint = period === 'intraday' ? series.points.at(-1)?.p : series.bars.at(-1)?.close;
  const latest = currentPrice != null && currentPrice > 0 ? currentPrice : (lastPoint ?? null);
  const quotePrice =
    state.quotes[symbol]?.price ??
    (props.detail?.snapshot.status === 'ready' ? props.detail.data?.last : null);
  const cost = props.dynamic ? (series.historyCosts?.at(-1)?.value ?? null) : inputs.cost;
  return {
    prefs,
    latest,
    reference,
    digits,
    cost,
    dynamic: props.dynamic,
    returnPct: compareCost(cost, props.dynamic ? lastPoint : quotePrice)?.pct ?? null,
  };
}
function useSessionData(props: SessionProps, inputs: ReturnType<typeof useChartInputs>) {
  const { state, symbol, big = false } = props;
  const { period, adjustment, quotePrevClose, prefs } = inputs;
  const key =
    state.layout === 'compact' || props.history.date
      ? null
      : ['viewport-v1', state.mode, symbol, period, adjustment, state.layout].join(':');
  const { onRange, restoreViewport, showLatest, historyCount } = useChartViewport(key, period === 'intraday');
  const { page, bars, isLoading, refresh, loadOlder, tickForming } = useChartData({
    historyCount,
    symbol,
    period,
    adjustment,
    revision: state.chartRevision,
    tick: state.chartTick,
    quotePrevClose,
    formingBar: prefs.formingBar,
  });
  const instance = useChartInstance(symbol, big, prefs, useRangePrefetch(onRange, loadOlder));
  return { page, bars, isLoading, refresh, tickForming, instance, restoreViewport, showLatest };
}
function useWorkspace(props: SessionProps) {
  const { symbol, intraday } = props;
  const inputs = useChartInputs(props);
  const { digits, prefs, period, adjustment, maxSubs, trades, reference, currentPrice } = inputs;
  const { page, bars, isLoading, refresh, tickForming, instance, restoreViewport, showLatest } =
    useSessionData(props, inputs);
  const indicators = useChartIndicators(
    prefs,
    bars,
    period === 'intraday' ? intraday?.points : undefined,
    maxSubs,
  );
  const markers = useChartMarkers(period, bars, indicators.points, trades);
  const historyCosts = useMemo(
    () => (inputs.historyTrades ? historicalCosts(inputs.historyTrades, period, markers.times) : undefined),
    [inputs.historyTrades, period, markers.times],
  );
  const series: ChartSeries = {
    ...indicators,
    ...markers,
    historyCosts,
    cost: adjustment === 'backward' || props.dynamic ? null : inputs.cost,
  };
  useChartRender(instance, series, prefs, symbol, reference, currentPrice, restoreViewport);

  const data = selectReadout(series, prefs, instance.hover, reference, digits);
  const note = [
    page?.note ?? (period === 'intraday' ? intraday?.reason || '分时' : ''),
    period !== 'intraday' && prefs.formingBar && tickForming && '形成中K线参与计算',
    reference != null && '右轴较昨收',
    isLoading && '加载中…',
  ]
    .filter(Boolean)
    .join(' · ');

  const lines = referenceLines(props, inputs, series);
  return {
    ...inputs,
    series,
    page,
    instance,
    data,
    refresh,
    showLatest,
    note,
    lines,
    hasBars: bars.length > 0,
  };
}

type Workspace = ReturnType<typeof useWorkspace>;
function ChartStatus({
  workspace,
  big,
  intraday,
}: {
  workspace: Workspace;
  big: boolean;
  intraday: WorkspaceProps['intraday'];
}) {
  const {
    digits,
    period,
    page,
    data: { currentBar, selectedTime },
    note,
  } = workspace;
  return (
    <>
      <div className="chart-note">
        {!big && selectedTime != null && currentBar ? (
          <span>
            开 {currentBar.open.toFixed(digits)}　高 {currentBar.high.toFixed(digits)}　低{' '}
            {currentBar.low.toFixed(digits)}
            {currentBar.volume != null && '　量 ' + sharesText(currentBar.volume)}
          </span>
        ) : (
          <span>{note}</span>
        )}
      </div>
      {period === 'intraday' && !intraday?.points.length && <div className="chart-empty">暂无走势</div>}
      {period !== 'intraday' && !page?.bars.length && !!page && (
        <div className="chart-empty">
          {page.status === 'denied' ? 'K线数据权限不足' : page.status === 'error' ? page.note : '暂无K线数据'}
        </div>
      )}
    </>
  );
}
function HistoryToolbar({ history }: Pick<SessionProps, 'history'>) {
  return (
    <div className="chart-toolbar">
      <button className="period-tab" onClick={() => history.selectDay('')}>
        ‹ 返回日 K
      </button>
      <span className="period-tab active">{history.date} 分时</span>
    </div>
  );
}
function SessionHeader({
  props,
  workspace,
  measure,
}: {
  props: SessionProps;
  workspace: Workspace;
  measure: ReturnType<typeof useMeasurement>;
}) {
  const { symbol, big = false } = props;
  const compact = props.state.layout === 'compact';
  const { period, adjustment, refresh, data } = workspace;
  return (
    <>
      {props.history.date ? (
        <HistoryToolbar history={props.history} />
      ) : (
        <ChartToolbar
          target={compact ? null : { symbol, mode: props.state.mode }}
          period={period}
          adjustment={adjustment}
          dynamic={props.dynamic}
          big={big}
          refresh={refresh}
        />
      )}
      {measure.active ? (
        <MeasureLegend measure={measure} digits={workspace.digits} />
      ) : (
        <ChartLegend items={data.legendOverlay} lines={workspace.lines} />
      )}
    </>
  );
}
function ChartSession(props: SessionProps) {
  const { symbol, big = false } = props;
  const workspace = useWorkspace(props);
  const measure = useMeasurement(workspace.instance.controllerRef);
  const compact = props.state.layout === 'compact';
  const { period, prefs, instance, data, hasBars } = workspace;
  const control = useMarkerActions(props.state, symbol, period, workspace.series.times, instance);
  const placement = control.trade ? (
    <MarkerPlacement
      trade={control.trade}
      instance={instance}
      points={workspace.series.points}
      mode={props.state.mode}
      symbol={symbol}
      cancel={control.cancel}
    />
  ) : null;
  return (
    <div className={'chart-workspace' + (big ? ' big' : '')}>
      <SessionHeader props={props} workspace={workspace} measure={measure} />
      <ChartCanvas
        placement={placement}
        series={workspace.series}
        measure={measure}
        instance={instance}
        data={data}
        period={period}
        symbol={symbol}
        crosshair={prefs.crosshair}
        showBar={big && hasBars}
      />
      <SessionFooter props={props} workspace={workspace} />
      <MarkerDialog control={control} state={props.state} />
      <ChartContextMenu
        markerMenu={control.menu}
        onMeasure={compact ? undefined : measure.start}
        onHistory={props.history.selectDay}
        instance={instance}
        symbol={symbol}
        big={big}
      />
    </div>
  );
}

function SessionFooter({ props, workspace }: { props: SessionProps; workspace: Workspace }) {
  const { period, prefs, instance, data, maxSubs, showLatest } = workspace;
  const big = props.big ?? false;
  return (
    <>
      <ChartLegend items={data.legendSub} />
      {period !== 'intraday' && (
        <IndicatorBar
          prefs={prefs}
          maxSubs={maxSubs}
          showLatest={showLatest}
          onLatest={() => instance.controllerRef.current?.goRealtime()}
        />
      )}
      {props.history.date && !props.history.series ? (
        <div className="chart-note" role="status">
          {props.history.error || '正在加载历史分时…'}
        </div>
      ) : (
        <ChartStatus workspace={workspace} big={big} intraday={props.intraday} />
      )}
    </>
  );
}
