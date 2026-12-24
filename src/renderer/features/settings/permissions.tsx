import { useEffect, useState } from 'react';
import { Button } from 'antd';
import { clock } from '@/renderer/format';
import { act } from '@/renderer/store/store';
import {
  probeSymbols,
  type ProbeSubscription,
  type PushTest,
  quotePermissionDenied,
  type QuoteDiagnostics,
  type QuoteLevel,
  type ViewState,
} from '@/shared/domain';
import ui from '@/renderer/app/shell.module.css';

function levelText(level: QuoteLevel | null) {
  return level === 'NONE' ? '无实时权限' : (level ?? '未知');
}

function subscriptionNotes(state: ViewState, report: QuoteDiagnostics) {
  const notes: string[] = [];
  if (report.granted === false)
    notes.push('请核对 OpenAPI 授权。订阅和历史 K 线额度均为零时，富途也会返回未授权。');
  if (state.connection.phase !== 'connected') {
    notes.push('行情连接尚未建立，暂时无法确认实时订阅结果。');
    return notes;
  }
  const entries = Object.entries(state.subscriptions);
  for (const market of ['SH', 'SZ'] as const) {
    const denied = entries.filter(
      ([symbol, status]) => symbol.startsWith(market + '.') && status === quotePermissionDenied,
    );
    if (!denied.length) continue;
    const label = market === 'SH' ? '沪市' : '深市';
    const level = market === 'SH' ? report.sh : report.sz;
    const snapshots = denied.filter(([symbol]) => state.quotes[symbol]?.snapshot).length;
    const reason = level === 'NONE' ? label + '无实时权限' : label + '推送被拒';
    const status =
      snapshots === denied.length
        ? snapshots + ' 只股票使用快照'
        : denied.length + ' 只股票中有 ' + snapshots + ' 只取得快照';
    notes.push(reason + '，' + status + '。');
  }
  if (entries.some(([, status]) => status === '行情读取授权不足'))
    notes.push('行情读取授权不足，请重新授权。');
  if (entries.some(([, status]) => status === '订阅额度不足'))
    notes.push('部分订阅因额度不足失败，请减少订阅后重新连接。');
  else if (report.remaining === 0) notes.push('无剩余订阅额度，新增订阅可能失败。');
  if (!notes.length && entries.length) {
    const active = entries.filter(([, status]) => status === '已订阅').length;
    notes.push('本工具已订阅 ' + active + ' / ' + entries.length + ' 只。');
  }
  if (!entries.length) notes.push('目前没有需要实时订阅的股票。');
  return notes;
}

const stages: Record<PushTest['stage'], string> = {
  token: '正在获取授权',
  connect: '连接中',
  auth: '鉴权中',
  subscribe: '订阅中',
  observe: '等待更新，最多 12 秒',
  done: '测试结束',
};

function frameText(row: ProbeSubscription, done: boolean) {
  if (row.status !== 'accepted') return '';
  if (!row.frames) return done ? '未收到报价' : '等待报价';
  if (row.lastAt == null) return '收到报价帧，价格或时间无效';
  const status = row.updated ? '收到实时更新' : row.frames === 1 ? '仅收到首帧' : '未确认新报价';
  return status + ' · ' + clock.format(row.lastAt);
}

function PushPanel({ state, back }: { state: ViewState; back: () => void }) {
  const report = state.pushTest;
  const running = report && report.stage !== 'done';
  useEffect(
    () => () => {
      void act({ type: 'clear-push-test' });
    },
    [],
  );
  return (
    <section className={ui.diagnostics} aria-label="实时推送测试">
      <div className={ui.inline}>
        <Button type="text" size="small" onClick={back}>
          ‹ 返回
        </Button>
        <strong>实时推送测试</strong>
        <Button
          size="small"
          onClick={() => void act({ type: running ? 'clear-push-test' : 'start-push-test' })}
        >
          {running ? '取消' : report ? '重测' : '开始'}
        </Button>
      </div>
      {report && (
        <dl aria-live="polite">
          <dt>WebSocket</dt>
          <dd>{report.connected ? '连接成功' : '—'}</dd>
          <dt>富途鉴权</dt>
          <dd>{report.authenticated ? '通过' : '—'}</dd>
        </dl>
      )}
      {report?.error ? (
        <p role="alert">{report.error}</p>
      ) : (
        report && <p role="status">{stages[report.stage]}</p>
      )}
      {probeSymbols.map(symbol => {
        const row = report?.subscriptions.find(item => item.symbol === symbol);
        return (
          <article className={ui.probe} key={symbol}>
            <strong>
              {symbol === 'SH.600519' ? '贵州茅台' : '平安银行'} · {symbol}
            </strong>
            {row && (
              <div>
                {row.response ?? (row.status === 'waiting' ? '未发送' : running ? '等待应答' : '无应答')}
              </div>
            )}
            {row?.status === 'accepted' && <div>{frameText(row, !running)}</div>}
            <details>
              <summary>订阅参数</summary>
              <code>{JSON.stringify({ id: 'probe-' + symbol, action: 'subscribe', quote: [symbol] })}</code>
            </details>
          </article>
        );
      })}
      {!report && <p>独立连接，可能临时占用两份订阅额度。结束后断开。</p>}
      {report?.subscriptions.some(row => row.status === 'accepted' && !row.updated) && (
        <p>
          {state.activeSession
            ? '短时间没有更新不代表权限不足。'
            : '当前不在已确认的交易时段，可能只有首帧。'}
        </p>
      )}
    </section>
  );
}

function usePermissionReport(state: ViewState) {
  const [report, setReport] = useState<QuoteDiagnostics>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const blocked = !state.authorized
    ? '请先返回设置，完成富途浏览器授权。'
    : state.mode === 'demo'
      ? '模拟模式不查询富途账户。请先切到实时行情。'
      : state.connection.phase === 'authorizing'
        ? '请先完成浏览器授权。'
        : '';
  useEffect(() => {
    if (blocked) return;
    let active = true;
    setReport(undefined);
    setError('');
    async function fetchDiagnostics() {
      try {
        const result = await window.desktop.run({ type: 'quote-diagnostics' });
        if (!active) return;
        if (result.diagnostics) setReport(result.diagnostics);
        else setError(result.error || '未能获取诊断结果。');
      } catch {
        if (active) setError('应用连接暂不可用，请重试。');
      }
    }
    void fetchDiagnostics();
    return () => {
      active = false;
    };
  }, [blocked, attempt]);
  return { blocked, report, error, retry: () => setAttempt(n => n + 1) };
}
function PermissionDetails({ state, report }: { state: ViewState; report: QuoteDiagnostics }) {
  return (
    <>
      <dl>
        <dt>OpenAPI</dt>
        <dd>{report.granted == null ? '未知' : report.granted ? '已授权' : '未授权或无额度'}</dd>
        <dt>沪市实时行情</dt>
        <dd>{levelText(report.sh)}</dd>
        <dt>深市实时行情</dt>
        <dd>{levelText(report.sz)}</dd>
        <dt>订阅已用 / 总额</dt>
        <dd>
          {report.used ?? '—'} / {report.total ?? '—'}
        </dd>
        <dt>剩余订阅额度</dt>
        <dd>{report.remaining ?? '—'}</dd>
      </dl>
      {report.permissionError && <p role="alert">权限查询 · {report.permissionError}</p>}
      {report.quotaError && <p role="alert">额度查询 · {report.quotaError}</p>}
      {subscriptionNotes(state, report).map(note => (
        <p key={note}>{note}</p>
      ))}
    </>
  );
}
export function PermissionPanel({ state, back }: { state: ViewState; back: () => void }) {
  const [testing, setTesting] = useState(false);
  const { blocked, report, error, retry } = usePermissionReport(state);
  const showTest = testing && !blocked;
  const busy = !blocked && !report && !error;
  return (
    <>
      <div className={ui.dialogPage} hidden={showTest}>
        <section className={ui.diagnostics} aria-label="行情权限诊断">
          <div className={ui.inline}>
            <Button type="text" size="small" onClick={back}>
              ‹ 返回
            </Button>
            <strong>行情权限诊断</strong>
            {!blocked && (
              <Button size="small" loading={busy} onClick={retry}>
                刷新
              </Button>
            )}
          </div>
          {!blocked && (
            <Button size="small" block id="open-push-test" onClick={() => setTesting(true)}>
              实时推送测试
            </Button>
          )}
          {blocked ? (
            <p>{blocked}</p>
          ) : busy ? (
            <p role="status">正在查询富途权限…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : (
            report && <PermissionDetails state={state} report={report} />
          )}
        </section>
      </div>
      {showTest && (
        <div className={ui.dialogPage}>
          <PushPanel state={state} back={() => setTesting(false)} />
        </div>
      )}
    </>
  );
}
