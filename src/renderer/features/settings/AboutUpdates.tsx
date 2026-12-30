import { Button, Progress, Switch } from 'antd';
import type { UpdateCommand, UpdateView } from '@/shared/contracts/update';
import { act } from '@/renderer/store/store';
import shell from '@/renderer/app/shell.module.css';
import ui from './updates.module.css';

const MIB = 1024 * 1024;
const size = (bytes: number) => (bytes / MIB).toFixed(1) + ' MB';
type Action = Exclude<UpdateCommand['action'], 'preference'>;
function send(action: Action) {
  void act({ type: 'update', action });
}
const options = [
  ['automatic', '自动检查更新'],
  ['autoDownload', '自动下载更新'],
  ['onExit', '从托盘退出时安装'],
] as const;
function Preferences({ view, disabled }: { view: UpdateView; disabled: boolean }) {
  return (
    <section>
      {options.map(([key, label]) => (
        <div key={key} className={ui.row}>
          {label}
          <Switch
            size="small"
            checked={view.preferences[key]}
            aria-label={label}
            disabled={disabled}
            onChange={enabled => void act({ type: 'update', action: 'preference', key, enabled })}
          />
        </div>
      ))}
      <small>更新前自动备份业务数据。隐藏到托盘不会安装。</small>
    </section>
  );
}
function dismiss(action: 'skip' | 'later', back: () => void) {
  send(action);
  back();
}
function Release({ view, back }: { view: UpdateView; back: () => void }) {
  const { latest, phase, bytes, speed } = view;
  if (!latest) return null;
  const ready = phase === 'ready';
  const available = phase === 'available';
  return (
    <section className={ui.card}>
      <div className={ui.row}>
        <b>v{latest.version}</b>
        <small>{size(latest.size)}</small>
      </div>
      <div className={ui.notes}>{latest.notes}</div>
      {phase === 'downloading' && (
        <>
          <Progress percent={Math.floor((bytes / latest.size) * 100)} size="small" />
          <small>
            {size(bytes)} / {size(latest.size)} · {size(speed)}/s
          </small>
          <Button size="small" onClick={() => send('cancel')}>
            取消下载
          </Button>
        </>
      )}
      {phase === 'verifying' && <small>正在校验安装包…</small>}
      {phase === 'installing' && <small>正在验证并备份数据，请稍候…</small>}
      {ready && (
        <Button type="primary" onClick={() => send('install')}>
          立即重启更新
        </Button>
      )}
      {available && (
        <Button type="primary" onClick={() => send('download')}>
          {bytes ? '继续下载' : '下载更新'}
        </Button>
      )}
      {(available || ready) && (
        <div className={ui.row}>
          <Button type="text" size="small" onClick={() => dismiss('skip', back)}>
            跳过此版本
          </Button>
          <Button type="text" size="small" onClick={() => dismiss('later', back)}>
            {ready ? '稍后安装' : '稍后提醒'}
          </Button>
        </div>
      )}
    </section>
  );
}

export function AboutUpdates({ view, back }: { view: UpdateView; back: () => void }) {
  const busy = !['idle', 'available', 'ready'].includes(view.phase);
  return (
    <div className={shell.dialogPage}>
      <section className={ui.page} aria-label="关于与更新">
        <header>
          <Button type="text" size="small" onClick={back}>
            ‹ 返回
          </Button>
          <b>关于与更新</b>
        </header>
        <div className={ui.row}>
          <b>随笺 v{view.current}</b>
          {view.supported && (
            <Button
              size="small"
              disabled={busy}
              loading={view.phase === 'checking'}
              onClick={() => send('check')}
            >
              检查更新
            </Button>
          )}
        </div>
        {view.result && <small>{view.result}</small>}
        {view.message && <p role="status">{view.message}</p>}
        {view.supported ? (
          <>
            <Release view={view} back={back} />
            <Preferences view={view} disabled={busy} />
            <small>
              上次检查　{view.checkedAt ? new Date(view.checkedAt).toLocaleString('zh-CN') : '尚未检查'}
            </small>
          </>
        ) : (
          <small>仅 Windows x64 安装版支持应用内更新。</small>
        )}
        <Button size="small" type="link" onClick={() => send('release')}>
          打开 GitHub 发布页 ↗
        </Button>
      </section>
    </div>
  );
}
