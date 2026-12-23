import { normalizeSymbol, type Stock } from '../shared/domain';
import { etfs } from '../shared/data/etfs';
import { stocks } from '../shared/data/stocks';

const compact = (text: string) => text.toUpperCase().replace(/[.\s]/g, '');
const keyOf = (query: string) => compact(query).replace(/^(\d{6})(SH|SZ)$/, '$2$1');
const catalog = new Map<string, { name: string; keys: string[] }>();
const exactNames = new Map<string, string | null>();

function add(code: string, name: string, initials = '') {
  const symbol = normalizeSymbol(code);
  const key = compact(name);
  catalog.set(symbol, { name, keys: [code, compact(symbol), key, initials] });
  exactNames.set(key, exactNames.has(key) ? null : symbol);
}
for (const [code, [name, initials]] of Object.entries(stocks)) add(code, name, initials);
for (const [code, name] of Object.entries(etfs)) add(code, name);

export function securityName(symbol: string) {
  return catalog.get(symbol)?.name ?? '';
}

export function resolveSecurity(input: string) {
  try {
    return normalizeSymbol(input);
  } catch {
    const symbol = exactNames.get(compact(input));
    if (symbol) return symbol;
    throw new Error('请从列表选择股票或 ETF，或输入沪深代码。');
  }
}

export function matchesStock(stock: Stock, query: string) {
  const key = keyOf(query);
  return (
    !key ||
    compact(stock.symbol).includes(key) ||
    compact(stock.name).includes(key) ||
    !!catalog.get(stock.symbol)?.keys.some(value => value.includes(key))
  );
}

export function securityMatches(query: string, local: Stock[] = []) {
  const key = keyOf(query);
  if (!key) return [];
  const exact = new Map<string, string>();
  const prefix = new Map<string, string>();
  const partial = new Map<string, string>();
  const collect = (symbol: string, name: string, keys: string[]) => {
    if (keys.includes(key)) exact.set(symbol, name);
    else if (keys.some(value => value.startsWith(key))) prefix.set(symbol, name);
    else if (keys.some(value => value.includes(key))) partial.set(symbol, name);
  };
  for (const stock of local) {
    collect(stock.symbol, stock.name || securityName(stock.symbol), [
      compact(stock.name),
      stock.symbol.slice(3),
      compact(stock.symbol),
    ]);
  }
  for (const [symbol, { name, keys }] of catalog) collect(symbol, name, keys);
  const matches = new Map([...exact, ...prefix, ...partial]);
  return Array.from(matches, ([symbol, name]) => ({ symbol, name }));
}
