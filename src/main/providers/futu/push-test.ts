import { probeSymbols, staleAfter, type PushTest } from '../../../shared/domain';
import { object, openQuoteSocket, parseQuote, quoteAuth } from './feed';

type Frame = Record<string, unknown>;
const explanations = new Map<number, string>([
  [-3, '参数或身份异常'],
  [-8, '不支持该标的'],
  [-9, '访问被拒'],
  [-11, '请求过于频繁'],
  [-12, '订阅额度不足'],
  [-13, '权限服务暂不可用'],
  [4002, '授权无效或过期'],
  [4003, '行情读取授权不足'],
]);

// 仅回显协议中的数字码和已知原因。原始服务端文本可能包含授权信息。
function failure(frame: Frame, skipped?: Frame) {
  const raw = frame.ret_code ?? frame.code ?? object(frame.data).code;
  const code = typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : null;
  const reason = skipped?.reason ?? object(frame.error).code;
  const names = new Map([
    ['permission_denied', '访问被拒'],
    ['unsupported', '不支持该标的'],
    ['rate_limited', '请求过于频繁'],
    ['quota_unavailable', '权限服务暂不可用'],
    ['invalid_parameter', '参数无效'],
    ['invalid_symbol', '标的无效'],
  ]);
  const prefix = code == null ? '' : String(code) + ' · ';
  if (typeof reason === 'string' && names.has(reason)) return prefix + reason + ' · ' + names.get(reason);
  return (
    prefix + (skipped ? '标的被跳过' : code == null ? '响应异常' : (explanations.get(code) ?? '请求失败'))
  );
}

interface ProbeHooks {
  token(): Promise<string>;
  changed(): void;
  now(): number;
}

// 测试连接不加入常规订阅集合，收到的 QUOTE 只做校验，不进入 acceptQuote。
export class PushProbe {
  private socket?: WebSocket;
  private timer?: ReturnType<typeof setTimeout>;
  private report?: PushTest;
  private pendingId = '';

  constructor(
    private readonly hooks: ProbeHooks,
    private readonly openSocket = openQuoteSocket,
  ) {}

  get result() {
    return this.report;
  }

  start() {
    if (this.report && this.report.stage !== 'done') return;
    const report: PushTest = {
      stage: 'token',
      connected: false,
      authenticated: false,
      subscriptions: probeSymbols.map(symbol => ({ symbol, status: 'waiting', frames: 0, updated: false })),
    };
    this.report = report;
    this.wait(16_000, '获取授权超时');
    void this.connect(report);
  }

  clear() {
    if (!this.report) return;
    this.report = undefined;
    this.disconnect();
    this.hooks.changed();
  }

  private disconnect() {
    clearTimeout(this.timer);
    this.pendingId = '';
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
  }

  private finish(error?: string) {
    if (!this.report || this.report.stage === 'done') return;
    this.report.stage = 'done';
    this.report.error = error;
    this.disconnect();
    this.hooks.changed();
  }

  private wait(ms: number, error?: string) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(error), ms);
    this.hooks.changed();
  }

  private async connect(report: PushTest) {
    try {
      const token = await this.hooks.token();
      if (this.report !== report || report.stage !== 'token') return;
      report.stage = 'connect';
      const socket = this.openSocket();
      this.socket = socket;
      this.wait(10_000, '连接超时');
      socket.addEventListener(
        'open',
        () => {
          if (socket !== this.socket) return;
          report.connected = true;
          report.stage = 'auth';
          this.send('probe-auth', { action: 'auth', ...quoteAuth(token) }, '鉴权超时');
        },
        { once: true },
      );
      socket.addEventListener('message', event => {
        if (socket !== this.socket || typeof event.data !== 'string') return;
        let frame: Frame;
        try {
          frame = object(JSON.parse(event.data));
        } catch {
          return;
        }
        this.receive(report, frame);
      });
      socket.addEventListener('close', event => {
        if (socket === this.socket) this.finish('连接断开' + (event.code ? ' · ' + event.code : ''));
      });
      socket.addEventListener('error', () => {
        if (socket === this.socket) this.finish('WebSocket 连接异常');
      });
    } catch {
      if (this.report === report)
        this.finish(report.stage === 'token' ? '无法获取富途授权，请重新连接。' : '无法建立连接');
    }
  }

  private send(id: string, fields: Frame, timeout: string) {
    this.pendingId = id;
    this.wait(8_000, timeout);
    try {
      this.socket!.send(JSON.stringify({ id, ...fields }));
    } catch {
      this.finish('发送请求失败');
    }
  }

  private next(report: PushTest) {
    const row = report.subscriptions.find(item => item.status === 'waiting');
    if (row) {
      report.stage = 'subscribe';
      row.status = 'pending';
      this.send(
        'probe-' + row.symbol,
        { action: 'subscribe', quote: [row.symbol] },
        row.symbol + ' 订阅超时',
      );
      return;
    }
    this.pendingId = '';
    if (!report.subscriptions.some(item => item.status === 'accepted' && !item.updated)) {
      this.finish();
      return;
    }
    report.stage = 'observe';
    this.wait(12_000);
  }

  private receive(report: PushTest, frame: Frame) {
    if (frame.type === 'QUOTE') {
      const row = report.subscriptions.find(item => item.symbol === frame.symbol);
      if (!row || (row.status !== 'accepted' && row.status !== 'pending')) return;
      const now = this.hooks.now();
      const quote = parseQuote(frame, now);
      row.frames++;
      if (quote && (row.lastAt == null || quote.at > row.lastAt)) {
        if (
          row.lastAt != null &&
          !quote.suspended &&
          now - quote.at <= staleAfter &&
          quote.at <= now + 5000
        ) {
          row.updated = true;
        }
        row.lastAt = quote.at;
      }
      if (
        report.stage === 'observe' &&
        report.subscriptions.every(item => item.status !== 'accepted' || item.updated)
      ) {
        this.finish();
      } else this.hooks.changed();
      return;
    }

    const id = frame.id ?? object(frame.data).id;
    if (!this.pendingId || (id != null && id !== this.pendingId)) return;
    if (report.stage === 'auth') {
      if (typeof frame.session_id !== 'string' || !frame.session_id) {
        if (frame.code != null || frame.ret_code != null || frame.error)
          this.finish('鉴权失败 · ' + failure(frame));
        return;
      }
      report.authenticated = true;
    } else {
      const row = report.subscriptions.find(item => item.status === 'pending');
      if (!row || (frame.ret_code == null && frame.code == null && !frame.error)) return;
      const skipped = Array.isArray(frame.skipped)
        ? frame.skipped.map(object).find(item => item.code === row.symbol)
        : undefined;
      const accepted = frame.ret_code === 0 && !skipped;
      row.status = accepted ? 'accepted' : 'rejected';
      row.response = accepted ? '0 · 已订阅' : failure(frame, skipped);
    }
    this.next(report);
  }
}
