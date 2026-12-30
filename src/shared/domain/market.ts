export type Mode = 'demo' | 'live';
// chart 为独立大图模式：复用当前窗口展示完整图表工作区。
export type WindowLayout = 'compact' | 'expanded' | 'chart' | 'mini';
export type Metric = 'price' | 'change';
export interface Quote {
  snapshot?: true;
  symbol: string;
  price: number;
  prevClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  suspended: boolean;
  at: number;
  receivedAt: number;
}
export interface Connection {
  phase: 'demo' | 'idle' | 'authorizing' | 'connecting' | 'connected' | 'retrying' | 'error';
  message: string;
}
export const staleAfter = 45_000;
export const quotePermissionDenied = '行情权限不足';
const exchangeTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

export function chinaClock(at: number) {
  const p = Object.fromEntries(exchangeTime.formatToParts(at).map(({ type, value }) => [type, value]));
  return {
    date: p.year + '-' + p.month + '-' + p.day,
    minute: Number(p.hour) * 60 + Number(p.minute),
    weekend: ['Sat', 'Sun'].includes(p.weekday),
  };
}

export function sessionStatus(at: number, tradingDay: boolean | null) {
  const { minute, weekend } = chinaClock(at);
  if (weekend || tradingDay === false) return { label: '休市', active: false };
  if (minute < 555) return { label: '盘前', active: false };
  if (minute < 570) return { label: '竞价时段', active: false };
  if (minute < 690 || (minute >= 780 && minute < 900)) {
    return { label: tradingDay ? '交易中' : '常规交易时段 · 日历待确认', active: true };
  }
  if (minute < 780) return { label: '午间休市', active: false };
  return { label: '已收盘', active: false };
}

export function isExchangeFund(symbol: string) {
  return /^(SH\.5|SZ\.1[568])/.test(symbol);
}

export function priceDigits(symbol: string): 2 | 3 {
  return isExchangeFund(symbol) ? 3 : 2;
}

export function normalizeSymbol(input: string): string {
  const value = input.trim().toUpperCase();
  const explicit = /^(SH|SZ)\.?(\d{6})$/.exec(value);
  if (explicit) return explicit[1] + '.' + explicit[2];
  const suffix = /^(\d{6})\.(SH|SZ)$/.exec(value);
  if (suffix) return suffix[2] + '.' + suffix[1];
  if (/^[56]\d{5}$/.test(value)) return 'SH.' + value;
  if (/^1[568]\d{4}$/.test(value)) return 'SZ.' + value;
  if (/^[03]\d{5}$/.test(value)) return 'SZ.' + value;
  throw new Error('请输入沪深代码，例如 600519、510300 或 159915。');
}

export function quoteValue(quote: Quote, metric: Metric): number | null {
  if (metric === 'price') return quote.price;
  if (!quote.prevClose || quote.prevClose <= 0) return null;
  return Math.round((quote.price / quote.prevClose - 1) * 100 * 1e6) / 1e6;
}

export function quoteChangeAmount(quote: Quote): number | null {
  if (!quote.prevClose || quote.prevClose <= 0) return null;
  return Math.round((quote.price - quote.prevClose) * 1e6) / 1e6;
}
