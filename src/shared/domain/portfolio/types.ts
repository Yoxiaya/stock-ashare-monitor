import { type Mode } from '@/shared/domain';

export const positionFields = [
  'name',
  'quantity',
  'average',
  'price',
  'value',
  'daily',
  'floating',
  'returnPct',
] as const;
export interface PositionPrefs {
  daily: boolean;
  sort: { key: (typeof positionFields)[number]; desc: boolean } | null;
}
export type TradeKind = 'opening' | 'buy' | 'sell';
export interface FeeBreakdown {
  commission: number;
  stampDuty: number;
  transfer: number;
}
export interface TradeInput {
  kind: TradeKind;
  quantity: number;
  price: number;
  fee: number;
  feePending?: boolean;
  feeSource?: 'estimated' | 'confirmed';
}
export interface TradeTiming {
  source: 'estimated' | 'located' | 'manual';
  at: number;
}
export interface Trade extends TradeInput {
  recordedAt?: number;
  timing?: TradeTiming;
  feeBreakdown?: FeeBreakdown;
  id: string;
  at: number;
  day: string;
  previousClose: number | null;
}
export interface PositionBook {
  symbol: string;
  name: string;
  trades: Trade[];
}
export type PositionCommand = { type: 'position'; mode: Mode; symbol: string } & (
  | {
      action: 'record';
      name: string;
      trade: TradeInput;
      editId?: string;
      executionTime?: string;
      estimatedAt?: number;
    }
  | { action: 'locate'; tradeId: string; markerAt: number }
  | { action: 'undo'; undoId: string }
  | { action: 'delete' }
  | { action: 'delete-trade'; tradeId: string }
);
