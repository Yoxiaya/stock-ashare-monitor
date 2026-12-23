import { chinaClock, quotePermissionDenied } from '../../../shared/domain';
import type { Connection, Quote } from '../../../shared/domain';

export const openQuoteSocket = () => new WebSocket('wss://webapi-quote.futunn.com/ws');
export const quoteAuth = (token: string) => ({
  data: { auth_type: 'oauth2', authorization: 'Bearer ' + token },
});
type Raw = Record<string, unknown>;
export function object(value: unknown): Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
}

export function parseQuote(frame: unknown, receivedAt: number, previous?: Quote): Quote | null {
  const message = object(frame);
  if (
    message.type !== 'QUOTE' ||
    typeof message.symbol !== 'string' ||
    !/^(SH|SZ)\.\d{6}$/.test(message.symbol)
  )
    return null;
  const data = object(message.data);
  const positive = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  const at = positive(data.data_time_ms);
  const suspended = data.suspension === true || data.sec_status === 'SUSPENDED';
  const price = positive(data.last_price) ?? (suspended ? previous?.price : null);
  if (!price || !at || at > receivedAt + 60_000) return null;
  const sameDay = previous && chinaClock(at).date === chinaClock(previous.at).date;
  return {
    symbol: message.symbol,
    price,
    at,
    receivedAt,
    suspended,
    prevClose: positive(data.prev_close_price) ?? (sameDay ? previous.prevClose : null),
    open: positive(data.open_price) ?? (sameDay ? previous.open : null),
    high: positive(data.high_price) ?? (sameDay ? previous.high : null),
    low: positive(data.low_price) ?? (sameDay ? previous.low : null),
    volume:
      typeof data.volume === 'number' && Number.isFinite(data.volume) && data.volume >= 0
        ? data.volume
        : null,
  };
}

interface Hooks {
  token(force?: boolean): Promise<string>;
  status(value: Connection): void;
  quote(frame: Raw): void;
  subscriptions(value: Record<string, string>): void;
  subscribed(symbols: string[]): void;
}
interface Pending {
  id: string;
  action: 'auth' | 'refresh' | 'subscribe' | 'unsubscribe';
  symbols: string[];
  timer: ReturnType<typeof setTimeout>;
}

export class FutuFeed {
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private refresh?: ReturnType<typeof setInterval>;
  private opening?: ReturnType<typeof setTimeout>;
  private pending?: Pending;
  private desired = new Set<string>();
  private active = new Set<string>();
  private rejected = new Map<string, string>();
  private stopped = true;
  private authed = false;
  private attempts = 0;
  private generation = 0;
  private seq = 0;
  private renewOnReconnect = false;
  private refreshing = false;

  constructor(
    private readonly hooks: Hooks,
    private readonly openSocket = openQuoteSocket,
  ) {}

  start() {
    this.stop();
    this.stopped = false;
    this.attempts = 0;
    this.renewOnReconnect = false;
    void this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    this.clean();
  }

  setSymbols(symbols: string[]) {
    this.desired = new Set(symbols);
    for (const key of this.rejected.keys()) if (!this.desired.has(key)) this.rejected.delete(key);
    this.publish();
    this.sync();
  }

  private clean() {
    this.generation++;
    clearTimeout(this.opening);
    clearTimeout(this.pending?.timer);
    clearInterval(this.refresh);
    this.pending = undefined;
    this.authed = false;
    this.refreshing = false;
    this.active.clear();
    this.rejected.clear();
    this.publish();
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
  }

  private reconnect(message: string) {
    if (this.stopped) return;
    this.clean();
    const wait = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts++, 5));
    this.hooks.status({ phase: 'retrying', message });
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), wait);
  }

  private fail(message: string) {
    this.stop();
    this.hooks.status({ phase: 'error', message });
  }

  private async connect() {
    const generation = this.generation;
    this.hooks.status({ phase: 'connecting', message: '正在连接富途云端行情' });
    try {
      const token = await this.hooks.token(this.renewOnReconnect);
      if (this.stopped || generation !== this.generation) return;
      const socket = this.openSocket();
      this.socket = socket;
      this.opening = setTimeout(() => this.reconnect('连接超时，正在自动重连'), 12_000);
      socket.addEventListener('open', () => {
        if (socket !== this.socket) return;
        clearTimeout(this.opening);
        this.send('auth', [], quoteAuth(token));
      });
      socket.addEventListener('message', event => {
        if (socket !== this.socket || typeof event.data !== 'string') return;
        let message: Raw;
        try {
          message = object(JSON.parse(event.data));
        } catch {
          return;
        }
        this.handle(message);
      });
      socket.addEventListener('close', () => {
        if (socket === this.socket) this.reconnect('富途连接已断开，正在自动重连');
      });
      socket.addEventListener('error', () => {
        if (socket === this.socket) this.reconnect('富途连接失败，正在自动重连');
      });
    } catch (error) {
      if (this.stopped || generation !== this.generation) return;
      const message = error instanceof Error ? error.message : '无法获取富途授权。';
      if (/重新连接|重新授权/.test(message)) this.fail(message);
      else this.reconnect('富途服务暂不可用，正在自动重连');
    }
  }

  private send(action: Pending['action'], symbols: string[], fields: Raw) {
    if (!this.socket || this.socket.readyState !== 1 || this.pending) return;
    const id = 'monitor-' + ++this.seq;
    this.pending = {
      id,
      action,
      symbols,
      timer: setTimeout(() => this.reconnect('富途响应超时，正在自动重连'), 10_000),
    };
    this.socket.send(JSON.stringify({ id, action, ...fields }));
  }

  private publish() {
    this.hooks.subscriptions(
      Object.fromEntries(
        [...this.desired].map(symbol => [
          symbol,
          this.rejected.get(symbol) ?? (this.active.has(symbol) ? '已订阅' : '待订阅'),
        ]),
      ),
    );
  }

  private sync() {
    if (!this.authed || this.pending || this.refreshing) return;
    const removed = [...this.active].filter(symbol => !this.desired.has(symbol)).slice(0, 400);
    if (removed.length) {
      this.send('unsubscribe', removed, { quote: removed });
      return;
    }
    const added = [...this.desired]
      .filter(symbol => !this.active.has(symbol) && !this.rejected.has(symbol))
      .slice(0, 400);
    if (added.length) this.send('subscribe', added, { quote: added });
  }

  private handle(message: Raw) {
    if (message.type === 'QUOTE') {
      if (
        this.authed &&
        typeof message.symbol === 'string' &&
        this.desired.has(message.symbol) &&
        !this.rejected.has(message.symbol)
      )
        this.hooks.quote(message);
      return;
    }
    const pending = this.pending;
    if (!pending) return;
    const data = object(message.data);
    const id = message.id ?? data.id;
    if (id !== undefined && id !== pending.id) return;
    const success =
      pending.action === 'auth' || pending.action === 'refresh'
        ? typeof message.session_id === 'string'
        : message.ret_code === 0;
    const errorCode = Number(message.code ?? message.ret_code ?? 0);
    if (!success && !errorCode) return;
    clearTimeout(pending.timer);
    this.pending = undefined;
    if (!success) {
      this.handleError(pending, errorCode);
      return;
    }
    if (pending.action === 'auth') {
      this.authed = true;
      this.attempts = 0;
      this.renewOnReconnect = false;
      this.hooks.status({ phase: 'connected', message: '富途 WebSocket 已连接' });
      this.refresh = setInterval(() => void this.refreshSession(), 4 * 60_000);
    } else if (pending.action === 'subscribe') {
      const skipped = new Map(
        (Array.isArray(message.skipped) ? message.skipped : []).map(item => {
          const value = object(item);
          return [value.code, value.reason] as const;
        }),
      );
      const subscribed: string[] = [];
      for (const symbol of pending.symbols) {
        if (skipped.has(symbol))
          this.rejected.set(
            symbol,
            skipped.get(symbol) === 'permission_denied' ? quotePermissionDenied : '不支持此标的',
          );
        else {
          this.active.add(symbol);
          subscribed.push(symbol);
        }
      }
      this.hooks.subscribed(subscribed);
    } else if (pending.action === 'unsubscribe') {
      for (const symbol of pending.symbols) this.active.delete(symbol);
    }
    this.publish();
    this.sync();
  }

  private handleError(pending: Pending, code: number) {
    if (pending.action === 'auth' || pending.action === 'refresh') {
      if (code === 4002 && !this.renewOnReconnect) {
        this.renewOnReconnect = true;
        this.reconnect('正在尝试更新富途授权');
      } else if (code === 4002 || code === 4003) {
        this.fail('富途行情授权无效，请检查账户权限并重新授权。');
      } else this.reconnect('富途会话不可用，正在自动重连');
      return;
    }
    const details: Record<number, string> = {
      [-8]: '不支持此标的',
      [-9]: quotePermissionDenied,
      [-12]: '订阅额度不足',
      [4003]: '行情读取授权不足',
    };
    if (pending.action === 'subscribe' && details[code]) {
      for (const symbol of pending.symbols) this.rejected.set(symbol, details[code]);
      this.publish();
      this.sync();
      return;
    }
    this.reconnect('富途订阅请求失败（' + code + '），正在自动重连');
  }

  private async refreshSession() {
    if (!this.authed || this.refreshing) return;
    if (this.pending) {
      this.reconnect('富途会话刷新遇到未完成请求，正在重连');
      return;
    }
    const generation = this.generation;
    this.refreshing = true;
    try {
      const token = await this.hooks.token();
      if (generation !== this.generation) return;
      this.send('refresh', [], { data: { authorization: 'Bearer ' + token } });
    } catch {
      if (generation === this.generation) this.reconnect('富途会话续期失败，正在自动重连');
    } finally {
      if (generation === this.generation) this.refreshing = false;
    }
  }
}
