import { useState, useEffect } from 'react';
import { Button } from 'antd';
import type { DataAction, DataStatus, ViewState, Mode, CommandResult } from '@/shared/domain';
import { UndoDeletion } from '@/renderer/features/portfolio/UndoDeletion';
import shell from '@/renderer/app/shell.module.css';
import ui from './data.module.css';

function formatTime(at?: number) {
  return at
    ? new Date(at).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '暂无';
}
async function requestData(action: DataAction, mode: Mode): Promise<CommandResult> {
  try {
    return await window.desktop.run({ type: 'data', action, mode });
  } catch {
    return { error: '无法连接本地数据服务。' };
  }
}
function useDataManager(mode: Mode) {
  const [status, setStatus] = useState<DataStatus>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const result = await requestData('status', mode);
      if (!active) return;
      setStatus(result.dataStatus);
      setMessage(result.error ?? '');
    }
    void load();
    return () => {
      active = false;
    };
  }, [mode]);
  async function run(action: DataAction) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    const result = await requestData(action, mode);
    if (result.dataStatus) setStatus(result.dataStatus);
    setMessage(result.error ?? result.notice ?? '');
    setBusy(false);
  }
  return { status, busy, message, run };
}
function StorageDetails({ status }: { status: DataStatus }) {
  return (
    <div className={ui.details}>
      <div>数据库 · {(status.bytes / 1024).toFixed(1)} KB</div>
      <small>{status.path}</small>
      <div>
        自动备份 <span>{formatTime(status.automaticAt)}</span>
      </div>
      <div>
        手动备份 <span>{formatTime(status.manualAt)}</span>
      </div>
      {status.warning && <strong role="alert">{status.warning}</strong>}
    </div>
  );
}
export function DataManagement({ state, back }: { state: ViewState; back: () => void }) {
  const { status, busy, message, run } = useDataManager(state.mode);
  const mode = state.mode === 'demo' ? '模拟' : '实盘';
  return (
    <div className={shell.dialogPage}>
      <section className={ui.page} aria-label="数据管理">
        <header>
          <Button size="small" type="text" disabled={busy} onClick={back}>
            ‹ 返回
          </Button>
          <b>数据管理</b>
        </header>
        {status && <StorageDetails status={status} />}
        <div className={ui.actions}>
          <Button type="primary" disabled={busy} onClick={() => run('backup')}>
            手动备份
          </Button>
          <Button disabled={busy} onClick={() => run('restore')}>
            恢复备份
          </Button>
          <Button disabled={busy} onClick={() => run('folder')}>
            备份目录
          </Button>
          <Button disabled={busy || state.hidePositions} onClick={() => run('export')}>
            导出 Excel
          </Button>
        </div>
        {message && <div role="status">{message}</div>}
        <small>
          每天首次运行备份，保留 30 天。备份含模拟和实盘，不含授权。Excel 仅导出{mode}
          流水。文件未加密，请妥善保管。
        </small>
        {state.hidePositions ? (
          <small>显示持仓后可导出或撤销。</small>
        ) : (
          <UndoDeletion mode={state.mode} undo={state.undo} busy={busy} />
        )}
      </section>
    </div>
  );
}
