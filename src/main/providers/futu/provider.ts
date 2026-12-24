import { FutuFeed, object, parseQuote } from './feed';
import { getFutu } from '@/main/services/market-client';
import type { QuoteProvider, Snapshot } from '@/main/providers/quote-provider';

export class FutuProvider extends FutuFeed implements QuoteProvider {
  async getSnapshots(symbols: string[]) {
    const data = await getFutu('stock-quote', {}, symbols);
    if (!Array.isArray(data.quote_list)) throw new Error('行情数据无效。');
    const snapshots: Snapshot[] = [];
    for (const row of data.quote_list) {
      const record = object(row);
      if (typeof record.code !== 'string' || !symbols.includes(record.code)) continue;
      const quote = parseQuote(
        { type: 'QUOTE', symbol: record.code, data: { ...record, data_time_ms: record.data_time } },
        Date.now(),
      );

      snapshots.push({
        symbol: record.code,
        name: typeof record.sc_name === 'string' ? record.sc_name.slice(0, 40) : '',
        quote: quote && { ...quote, snapshot: true },
      });
    }
    return snapshots;
  }

  async isTradingDay(day: string) {
    const data = await getFutu('trading-days', { market: 'SH', start: day, end: day });
    if (!Array.isArray(data.trading_days)) throw new Error('交易日历返回无效');
    return data.trading_days.some(entry => object(entry).time === day);
  }
}
