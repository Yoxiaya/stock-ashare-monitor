import { useState } from 'react';
import { DataManagement } from './DataManagement';
import { Button } from 'antd';
import { type Command, type ViewState } from '@/shared/domain';
import { act, show } from '@/renderer/store/store';
import { PermissionPanel } from '@/renderer/features/settings/permissions';
import ui from '@/renderer/app/shell.module.css';
export function Settings({ state }: { state: ViewState }) {
  const [managing, setManaging] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  return (
    <>
      <div className={ui.dialogPage} hidden={diagnosing || managing}>
        <SettingsHome manage={() => setManaging(true)} state={state} diagnose={() => setDiagnosing(true)} />
      </div>
      {managing && <DataManagement state={state} back={() => setManaging(false)} />}
      {diagnosing && <PermissionPanel state={state} back={() => setDiagnosing(false)} />}
    </>
  );
}

function SettingsHome({
  state,
  diagnose,
  manage,
}: {
  state: ViewState;
  diagnose: () => void;
  manage: () => void;
}) {
  const send = (command: Command, notice?: string) => {
    show(null);
    void act(command, notice);
  };
  const demo = state.mode === 'demo';
  return (
    <div className={ui.settings}>
      <p>{state.connection.message}</p>
      {state.authorizationMessage && state.authorizationMessage !== state.connection.message && (
        <p>{state.authorizationMessage}</p>
      )}
      <div>
        富途云端
        <Button
          disabled={state.connection.phase === 'authorizing'}
          onClick={() => send({ type: 'authorize' })}
        >
          {state.authorized ? '重新授权' : '浏览器授权'}
        </Button>
      </div>
      {state.authorized && (
        <div>
          实盘连接
          <Button onClick={() => send(demo ? { type: 'mode', mode: 'live' } : { type: 'reconnect' })}>
            {demo ? '切到实时行情' : '重新连接'}
          </Button>
        </div>
      )}
      <div>
        数据管理
        <Button id="data-management" onClick={manage}>
          备份与恢复
        </Button>
      </div>
      {state.backupWarning && <p role="alert">{state.backupWarning}</p>}
      <div>
        行情权限诊断
        <Button id="quote-diagnostics" onClick={diagnose}>
          查看
        </Button>
      </div>
      <div>
        模拟行情
        <Button disabled={demo} onClick={() => send({ type: 'mode', mode: 'demo' })}>
          {demo ? '正在使用' : '切到模拟行情'}
        </Button>
      </div>
      <div>
        开始菜单
        <Button onClick={() => send({ type: 'notification-shortcut' }, '已注册快捷方式')}>
          注册快捷方式
        </Button>
      </div>
    </div>
  );
}
