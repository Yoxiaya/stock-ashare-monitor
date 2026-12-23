import { priceDigits } from '../../shared/domain';
import type { Quote, Stock, ViewState } from '../../shared/domain';

import { sample } from '../database/profile';

let step = 0;
export function simulateQuotes(
  stocks: Stock[],
  quotes: ViewState['quotes'],
  acceptQuote: (quote: Quote, push: boolean) => void,
  onlySymbol?: string,
) {
  step++;
  const at = Date.now();
  for (const [index, stock] of stocks.entries()) {
    if (onlySymbol && stock.symbol !== onlySymbol) continue;
    const base = sample.find(({ symbol }) => symbol === stock.symbol);
    const digits = priceDigits(stock.symbol);
    const reference = base?.price ?? (digits === 3 ? 3 + index * 0.1 : 38 + index * 7);
    const previous = quotes[stock.symbol];
    const price = Number(
      (reference + (Math.sin(step / 4 + index) + Math.sin(step / 8)) * reference * 0.0018).toFixed(digits),
    );
    acceptQuote(
      {
        symbol: stock.symbol,
        price,
        prevClose: base?.close ?? reference * 0.99,
        open: previous?.open ?? reference * 0.996,
        high: Math.max(previous?.high ?? reference, price),
        low: Math.min(previous?.low ?? reference, price),
        volume: (previous?.volume ?? (index + 1) * 1_750_000) + 1800,
        at,
        receivedAt: at,
        suspended: false,
      },
      true,
    );
  }
}
