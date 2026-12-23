import { chinaClock, priceDigits, quotePermissionDenied, staleAfter } from '../shared/domain';
import type { Quote, ViewState } from '../shared/domain';
export const money = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const int = new Intl.NumberFormat('zh-CN');
export const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
export const minuteClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const fundPrice = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
export const holdingPrice = (value: number | null) => (value == null ? '—' : fundPrice.format(value));

export const amount = (value: number | null | undefined, symbol = '') =>
  value == null ? '—' : (priceDigits(symbol) === 3 ? fundPrice : money).format(value);
export const percent = (value: number | null) =>
  value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(2) + '%';
export const signedAmount = (value: number | null, symbol = '') =>
  value == null ? '—' : (value > 0 ? '+' : '') + amount(value, symbol);
export const trend = (value: number | null) =>
  value == null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down';
export const trimNumber = (value: number) =>
  value
    .toFixed(2)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
export const compactValue = (value: number) => {
  const abs = Math.abs(value);
  if (abs >= 1e8) return trimNumber(value / 1e8) + '亿';
  if (abs >= 1e4) return trimNumber(value / 1e4) + '万';
  return trimNumber(value);
};
// 快照与日 K 的量纲不同：快照比率已是百分数，日 K 换手率是小数比例，禁止复用同一转换。
export const sharesText = (value: number | null) =>
  value == null ? '—' : compactValue(Math.round(value)) + '股';
export const yuanText = (value: number | null) => (value == null ? '—' : compactValue(value) + '元');
export const plainPct = (value: number | null) => (value == null ? '—' : trimNumber(value) + '%');
export const ratioText = (value: number | null) => (value == null ? '—' : trimNumber(value));
export function status(state: ViewState, symbol: string, quote?: Quote) {
  if (state.mode === 'demo') return quote ? '模拟' : '等待模拟报价';
  const subscription = state.subscriptions[symbol];
  if (subscription === quotePermissionDenied && quote?.snapshot) {
    if (quote.suspended) return '快照 · 停牌';
    if (state.activeSession && Date.now() - quote.at > staleAfter) return '快照未更新';
    return '快照';
  }
  if (subscription && !['已订阅', '待订阅'].includes(subscription)) return subscription;
  if (state.connection.phase === 'idle') return '未连接';
  if (state.connection.phase !== 'connected') return '连接中断';
  if (quote?.suspended) return '停牌';
  if (!quote) return subscription === '已订阅' ? '等待报价' : '待订阅';
  if (!state.activeSession) return state.session;
  if (Date.now() - quote.at > staleAfter) return '报价未更新';
  return '已更新';
}

export const connectionLabels: Record<ViewState['connection']['phase'], string> = {
  demo: '模拟行情',
  idle: '富途未连接',
  authorizing: '等待授权',
  connecting: '正在连接',
  connected: '富途已连接',
  retrying: '正在重连',
  error: '连接异常',
};

export function fullTime(at: number) {
  if (!at) return '—';
  return (
    (chinaClock(at).date === chinaClock(Date.now()).date ? '' : chinaClock(at).date + ' ') + clock.format(at)
  );
}
