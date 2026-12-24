import type { ChartSeries } from './types';
import { priceDigits } from '@/shared/domain';
import { useHistoricalIntraday } from './hooks/useHistoricalIntraday';
import { useMemo } from 'react';
import type { DetailView, IntradayPoint, ViewState } from '@/shared/domain';
import { isMinutePeriod } from '@/shared/kline';
import type { Adjustment } from '@/shared/kline';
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
import { useChartViewport } from '@/renderer/features/chart/hooks/useChartViewport';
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
  const key = [mode, props.symbol, chartPrefs.period, chartPrefs.adjustment, props.big].join(':');
  return <ChartView key={key} {...props} />;
}

interface SessionProps extends WorkspaceProps {
  history: ReturnType<typeof useHistoricalIntraday>;
}

function ChartView(props: WorkspaceProps) {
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

function useChartInputs({ state, symbol, detail, intraday, history, big = false }: SessionProps) {
  const digits = priceDigits(symbol);
  // 每次 IPC 都会复制配置，内容不变时复用图表设置，避免频繁重绘。
  const prefsKey = JSON.stringify(
    history.date ? { ...state.chartPrefs, period: 'intraday' } : state.chartPrefs,
  );
  const prefs = useMemo<ChartPrefs>(() => JSON.parse(prefsKey), [prefsKey]);
  const period = prefs.period;
  const adjustment: Adjustment = period === 'intraday' || isMinutePeriod(period) ? 'none' : prefs.adjustment;
  const quote = history.date ? undefined : state.quotes[symbol];
  const snapshot = !history.date && detail?.snapshot.status === 'ready' ? detail.data : null;
  const quotePrevClose = quote?.prevClose ?? snapshot?.prevClose ?? intraday?.prevClose ?? null;
  const maxSubs = big ? LARGE_SUBCHART_LIMIT : COMPACT_SUBCHART_LIMIT;
  const trades = state.hidePositions
    ? undefined
    : state.positions.find(book => book.symbol === symbol)?.trades;
  const reference =
    adjustment === 'backward' || !quotePrevClose || quotePrevClose <= 0 ? null : quotePrevClose;
  const currentPrice = adjustment === 'backward' ? null : (quote?.price ?? snapshot?.last ?? null);

  return { digits, prefs, period, adjustment, quotePrevClose, maxSubs, trades, reference, currentPrice };
}
function useWorkspace(props: SessionProps) {
  const { state, symbol, big = false, intraday } = props;
  const inputs = useChartInputs(props);
  const { digits, prefs, period, adjustment, quotePrevClose, maxSubs, trades, reference, currentPrice } =
    inputs;
  const { page, bars, isLoading, refresh, loadOlder, tickForming } = useChartData({
    symbol,
    period,
    adjustment,
    revision: state.chartRevision,
    tick: state.chartTick,
    quotePrevClose,
    formingBar: prefs.formingBar,
  });
  const viewportKey = [state.mode, symbol, period, adjustment, state.layout].join(':');
  const { onRange, restoreViewport, showLatest } = useChartViewport(
    viewportKey,
    big || state.layout === 'expanded',
    loadOlder,
  );
  const instance = useChartInstance(symbol, big, prefs, onRange);
  const indicators = useChartIndicators(
    prefs,
    bars,
    period === 'intraday' ? intraday?.points : undefined,
    maxSubs,
  );
  const markers = useChartMarkers(period, bars, indicators.points, trades);
  const series: ChartSeries = { ...indicators, ...markers };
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

  const lastPoint = period === 'intraday' ? series.points.at(-1)?.p : bars.at(-1)?.close;
  const latest = currentPrice != null && currentPrice > 0 ? currentPrice : (lastPoint ?? null);
  const lines = { prefs, latest, reference, digits };
  return { ...inputs, page, instance, data, refresh, showLatest, note, lines, hasBars: bars.length > 0 };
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
function ChartSession(props: SessionProps) {
  const { symbol, big = false } = props;
  const workspace = useWorkspace(props);
  const { period, adjustment, prefs, instance, data, maxSubs, refresh, showLatest, hasBars } = workspace;
  return (
    <div className={'chart-workspace' + (big ? ' big' : '')}>
      {props.history.date ? (
        <HistoryToolbar history={props.history} />
      ) : (
        <ChartToolbar period={period} adjustment={adjustment} big={big} refresh={refresh} />
      )}
      <ChartLegend items={data.legendOverlay} lines={workspace.lines} />

      <ChartCanvas
        instance={instance}
        data={data}
        period={period}
        symbol={symbol}
        crosshair={prefs.crosshair}
        showBar={big && hasBars}
      />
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
      <ChartContextMenu onHistory={props.history.selectDay} instance={instance} symbol={symbol} big={big} />
    </div>
  );
}
