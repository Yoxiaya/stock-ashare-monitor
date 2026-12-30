import { WindowAppearance } from './WindowAppearance';
import { AboutUpdates } from './AboutUpdates';
import { useState } from 'react';
import { DataManagement } from './DataManagement';
import { Button } from 'antd';
import { type Command, type ViewState } from '@/shared/domain';
import { act, show } from '@/renderer/store/store';
import { PermissionPanel } from '@/renderer/features/settings/permissions';
import ui from '@/renderer/app/shell.module.css';
export function Settings({ state }: { state: ViewState }) {
  const [appearance, setAppearance] = useState(false);
  const [managing, setManaging] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [about, setAbout] = useState(false);
  return (
    <>
      <div className={ui.dialogPage} hidden={diagnosing || managing || appearance || about}>
        <SettingsHome
          about={() => setAbout(true)}
          appearance={() => setAppearance(true)}
          manage={() => setManaging(true)}
          state={state}
          diagnose={() => setDiagnosing(true)}
        />
      </div>
      {appearance && <WindowAppearance state={state} back={() => setAppearance(false)} />}
      {about && state.update && <AboutUpdates view={state.update} back={() => setAbout(false)} />}
      {managing && <DataManagement state={state} back={() => setManaging(false)} />}
      {diagnosing && <PermissionPanel state={state} back={() => setDiagnosing(false)} />}
    </>
  );
}

interface HomeProps {
  state: ViewState;
  diagnose: () => void;
  manage: () => void;
  appearance: () => void;
  about: () => void;
}
function SettingsHome({ about, state, diagnose, manage, appearance }: HomeProps) {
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
      <Authorization state={state} send={send} />
      <div>
        窗口与外观
        <Button id="appearance" onClick={appearance}>
          设置
        </Button>
      </div>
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
      <SystemActions demo={demo} send={send} />
      {state.update && (
        <div>
          关于与更新
          <Button id="about-updates" onClick={about}>
            {state.update.phase === 'downloading'
              ? '下载中'
              : state.update.badge
                ? '发现新版本'
                : 'v' + state.update.current}
          </Button>
        </div>
      )}
    </div>
  );
}

function Authorization({ state, send }: { state: ViewState; send: (command: Command) => void }) {
  const demo = state.mode === 'demo';
  return (
    <>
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
    </>
  );
}

function SystemActions({ demo, send }: { demo: boolean; send: (command: Command, notice?: string) => void }) {
  return (
    <>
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
    </>
  );
}
