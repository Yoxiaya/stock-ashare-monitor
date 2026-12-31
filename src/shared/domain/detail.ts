import type { Adjustment, CandleBar, ChartPeriod } from '@/shared/kline';
export type DetailTab = 'overview' | 'technical';
export type DetailChartResource = 'intraday' | 'kline';
export type DetailStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'denied' | 'error';

// 详情页单个数据资源（快照 / 分时 / 日线）的状态。at 为数据自身时间，fetchedAt 为取回时间，note 为可直接展示的安全提示。
export interface DetailResourceView {
  status: DetailStatus;
  at: number;
  fetchedAt: number;
  note: string;
}

// 行情快照解析结果。null 表示缺失或无效（分母无效、文档用 0 表示无数据等），渲染层统一显示「—」。
export interface DetailSnapshotData {
  symbol: string;
  updateTime: number;
  last: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  volume: number | null;
  turnover: number | null;
  avgPrice: number | null;
  turnoverRate: number | null;
  amplitude: number | null;
  volumeRatio: number | null;
  bidPrice: number | null;
  askPrice: number | null;
  bidAskRatio: number | null;
  pe: number | null;
  peTtm: number | null;
  pb: number | null;
  dividendTtm: number | null;
  totalMarketVal: number | null;
  circularMarketVal: number | null;
  issuedShares: number | null;
  outstandingShares: number | null;
  change5: number | null;
  change20: number | null;
  change60: number | null;
}

export interface IntradayPoint {
  high?: number;
  low?: number;
  t: number;
  p: number;
  volume?: number;
  average?: number;
}
export interface IntradaySeries {
  date: string;
  prevClose: number | null;
  points: IntradayPoint[];
}
export interface KlineBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnoverRate: number | null;
}
export interface KlineSeries {
  asOf: string;
  bars: KlineBar[];
}

export interface DetailView {
  symbol: string;
  tab: DetailTab;
  snapshot: DetailResourceView;
  intraday: DetailResourceView;
  kline: DetailResourceView & { asOf: string; bars: number };
  data: DetailSnapshotData | null;
}

// 形成中 K 线的小步更新：仅随真实有效报价推进，绝不进入提醒管线。
export interface ChartTick {
  symbol: string;
  period: ChartPeriod;
  adjustment: Adjustment;
  forming: CandleBar | null;
  seq: number;
}
