import type { Quote } from '../../shared/domain';

export interface Snapshot {
  symbol: string;
  name: string;
  quote: Quote | null;
}

export interface QuoteProvider {
  start(): void;
  stop(): void;
  setSymbols(symbols: string[]): void;
  getSnapshots(symbols: string[]): Promise<Snapshot[]>;
  isTradingDay(day: string): Promise<boolean>;
}
