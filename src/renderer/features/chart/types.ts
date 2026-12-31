import type { CandleBar } from '@/shared/kline';
import type { IntradayPoint } from '@/shared/domain';
import type { TradeBucket, HistoricalCost } from '@/shared/positions';
import type { Logical, LogicalRange, MouseEventParams, Time } from 'lightweight-charts';

export type SubKind = 'vol' | 'macd' | 'kdj' | 'rsi' | 'obv';
export interface LinePoints {
  id: string;
  label: string;
  color: string;
  data: Array<{ time: Time; value: number }>;
}
export interface HistPoints {
  id: string;
  color: string;
  data: Array<{ time: Time; value: number; color?: string }>;
}
export interface SubSpec {
  kind: SubKind;
  histograms: HistPoints[];
  lines: LinePoints[];
  guides: Array<{ price: number; color: string; label: string }>;
}
export interface PriceLineSpec {
  id: string;
  price: number;
  color: string;
  label: string;
  dashed: boolean;
  axisLabel: boolean;
}

export interface ControllerHooks {
  onLegend(params: MouseEventParams<Time> | null): void;
  onRange(range: LogicalRange | null, lastIndex: number): void;
  onContext(info: {
    marker?: MarkerHit;
    tradingDate?: string;
    x: number;
    y: number;
    price: number | null;
    lineId: string | null;
    lineKind: 'hline' | null;
  }): void;
  onHLineDrag(id: string, price: number): void;
  onPlotDoubleClick(): void;
}

export interface MarkerHit {
  time: number;
  side: 'buy' | 'sell';
}
export interface TradeMarker {
  time: number;
  index: Logical;
  price: number;
  hasBuy: boolean;
  hasSell: boolean;
  style: 'estimated' | 'auto' | 'confirmed';
}

export interface ChartSeries {
  times: number[];
  cost: number | null;
  historyCosts?: HistoricalCost[];
  bars: CandleBar[];
  points: IntradayPoint[];
  buckets: Map<number, TradeBucket>;
  markers: TradeMarker[];
  overlayLines: LinePoints[];
  subLines: SubSpec[];
}
export type ChartHover = {
  marker?: MarkerHit;
  time: Time;
  x: number;
  y: number;
  left: boolean;
  paneIndex: number;
};
export type ContextTarget = Parameters<ControllerHooks['onContext']>[0];
