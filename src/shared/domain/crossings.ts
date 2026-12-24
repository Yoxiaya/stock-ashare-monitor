import { chinaClock, quoteValue, staleAfter, type Mode, type Metric, type Quote } from './market';
export type Direction = 'above' | 'below';
export interface Rule {
  id: string;
  symbol: string;
  metric: Metric;
  direction: Direction;
  threshold: number;
}
export interface Alert extends Rule {
  name: string;
  mode: Mode;
  price: number;
  value: number;
  at: number;
}
export class Crossings {
  private readonly previous = new Map<string, { value: number; at: number }>();

  clear() {
    this.previous.clear();
  }
  forget(id: string) {
    this.previous.delete(id);
  }

  update(rule: Rule, quote: Quote, now: number): number | null {
    if (quote.snapshot) return null;
    const value = quoteValue(quote, rule.metric);
    if (value === null || quote.suspended || now - quote.at > staleAfter || quote.at - now > 5_000) {
      this.forget(rule.id);
      return null;
    }
    const previous = this.previous.get(rule.id);
    this.previous.set(rule.id, { value, at: quote.at });
    if (
      !previous ||
      quote.at - previous.at > staleAfter ||
      chinaClock(previous.at).date !== chinaClock(quote.at).date
    )
      return null;
    if (rule.direction === 'above' && previous.value < rule.threshold && value >= rule.threshold)
      return value;
    if (rule.direction === 'below' && previous.value > rule.threshold && value <= rule.threshold)
      return value;
    return null;
  }
}
