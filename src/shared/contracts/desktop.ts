import type { ChartPeriod, ChartQuery, KlinePage } from '@/shared/kline';
import type { DailyProfit, PositionBook, PositionCommand, PositionPrefs } from '@/shared/positions';
import type { ChartPrefs } from '@/shared/chart-prefs';
import type {
  IntradayPoint,
  IntradaySeries,
  KlineSeries,
  DetailView,
  DetailTab,
  ChartTick,
  DetailChartResource,
} from '@/shared/domain/detail';
import type { Mode, Quote, Connection, WindowLayout } from '@/shared/domain/market';
import type { Stock, Group, SortSettings, WatchSort, SortMode } from '@/shared/domain/watchlist';
export type GroupSeries =
  { kind: 'intraday'; series: IntradaySeries } | { kind: 'daily'; prices: { date: string; price: number }[] };
export interface UndoInfo {
  id: string;
  symbol: string;
  count: number;
}
export type DataAction = 'status' | 'backup' | 'restore' | 'export' | 'folder';
export interface DataStatus {
  path: string;
  bytes: number;
  automaticAt?: number;
  manualAt?: number;
  warning?: string;
}
import type { WindowAction, WindowTools } from '../window-prefs';
import type { UpdateView, UpdateCommand } from './update';
export interface ViewState {
  update?: UpdateView;
  windowTools: WindowTools;
  undo?: UndoInfo;
  backupWarning?: string;
  funds?: import('../domain/portfolio/funds').FundsAccount;
  positions: PositionBook[];
  positionPrefs: PositionPrefs;
  hidePositions: boolean;
  layout: WindowLayout;
  mode: Mode;
  authorized: boolean;
  authorizationMessage: string;
  connection: Connection;
  session: string;
  activeSession: boolean;
  stocks: Stock[];
  groups: Group[];
  sorts: SortSettings;
  quotes: Record<string, Quote>;
  subscriptions: Record<string, string>;
  series: Record<string, IntradayPoint[]>;
  profits: Record<string, DailyProfit>;
  profitError: boolean;
  detail: DetailView | null;
  chartPrefs: ChartPrefs;
  symbolPeriods: Record<string, ChartPeriod>;
  chartTick: ChartTick | null;
  chartRevision: number;
  pushTest?: PushTest;
}
export const probeSymbols = ['SH.600519', 'SZ.000001'] as const;

export interface ProbeSubscription {
  symbol: (typeof probeSymbols)[number];
  status: 'waiting' | 'pending' | 'accepted' | 'rejected';
  response?: string;
  frames: number;
  lastAt?: number;
  updated: boolean;
}

export interface PushTest {
  stage: 'token' | 'connect' | 'auth' | 'subscribe' | 'observe' | 'done';
  connected: boolean;
  authenticated: boolean;
  error?: string;
  subscriptions: ProbeSubscription[];
}

export type QuoteLevel = 'NONE' | 'LV1' | 'LV2' | 'LV3' | 'SF';

export interface QuoteDiagnostics {
  granted: boolean | null;
  sh: QuoteLevel | null;
  sz: QuoteLevel | null;
  total: number | null;
  used: number | null;
  remaining: number | null;
  permissionError?: string;
  quotaError?: string;
}

export type Command =
  | UpdateCommand
  | { type: 'data'; action: DataAction; mode: Mode }
  | import('../domain/portfolio/funds').FundsCommand
  | PositionCommand
  | { type: 'position-prefs'; mode: Mode; prefs: PositionPrefs }
  | { type: 'position-privacy'; mode: Mode; hidden: boolean }
  | { type: 'quote-diagnostics' }
  | { type: 'start-push-test' }
  | { type: 'clear-push-test' }
  | { type: 'add'; symbol: string; name: string }
  | { type: 'remove'; symbol: string }
  | { type: 'mode'; mode: Mode }
  | { type: 'authorize' }
  | { type: 'notification-shortcut' }
  | { type: 'close-window' }
  | ({ type: 'window-tools' } & WindowAction)
  | { type: 'window-layout'; layout: WindowLayout }
  | { type: 'exit-chart' }
  | { type: 'reconnect' }
  | { type: 'detail-target'; symbol: string | null; tab: DetailTab }
  | { type: 'detail-refresh' }
  | { type: 'group-series'; symbol: string; mode: Mode; kind: GroupSeries['kind']; refresh?: boolean }
  | { type: 'detail-chart'; resource: DetailChartResource }
  | { type: 'detail-chart'; resource: 'historical-intraday'; symbol: string; date: string; matchMode?: Mode }
  | { type: 'groups-view'; visible: boolean }
  | { type: 'watch-order'; symbols: string[] }
  | { type: 'sort-mode'; page: 'watch'; mode: WatchSort }
  | { type: 'sort-mode'; page: 'groups' | 'members'; mode: SortMode }
  | { type: 'group-add'; name: string }
  | { type: 'group-rename'; id: string; name: string }
  | { type: 'group-delete'; id: string }
  | { type: 'group-collapsed'; id: string; collapsed: boolean }
  | { type: 'groups-collapse'; collapsed: boolean }
  | { type: 'group-order'; ids: string[] }
  // 分组内拖拽排序时 from 与 to 相同；从自选加入分组时 from 为 null；before 为 null 表示追加到末尾。
  | { type: 'group-move'; symbol: string; from: string | null; to: string; before: string | null }
  | { type: 'group-add-stock'; id: string; symbol: string; name: string }
  | { type: 'group-remove-stock'; id: string; symbol: string }
  // 图表：按需批量取 K 线分页；保存图表偏好。
  | { type: 'kline-data'; query: ChartQuery; costComparison?: boolean }
  | { type: 'chart-period'; mode: Mode; symbol: string; period: ChartPeriod }
  | { type: 'chart-prefs'; patch: Record<string, unknown> };

// run 的返回值除了错误提示外，可按需返回图表用的批量数据（分时、日 K），避免 ViewState 反复携带整份历史。
export interface CommandResult {
  dataStatus?: DataStatus;
  notice?: string;
  diagnostics?: QuoteDiagnostics;
  error?: string;
  groupSeries?: GroupSeries;
  intraday?: IntradaySeries | null;
  kline?: KlineSeries | null;
  klinePage?: KlinePage | null;
}
export interface DesktopApi {
  getState(): Promise<ViewState>;
  run(command: Command): Promise<CommandResult>;
  onState(listener: (state: ViewState) => void): () => void;
}
