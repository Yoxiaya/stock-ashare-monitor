import { useState } from 'react';
import { Button, Switch } from 'antd';
import type { ViewState } from '@/shared/domain';
import {
  colorNames,
  defaultWindowPrefs,
  hotkeyNames,
  hotkeys,
  maxOpacity,
  minOpacity,
  opacityStep,
  type WindowPrefs,
} from '@/shared/window-prefs';
import { run, show } from '@/renderer/store/store';
import shell from '@/renderer/app/shell.module.css';
import css from './appearance.module.css';

type Props = { state: Pick<ViewState, 'windowTools' | 'groups' | 'layout'>; back: () => void };
type Editor = { prefs: WindowPrefs; change: (patch: Partial<WindowPrefs>) => void };
function Opacity({ prefs, change }: Editor) {
  return (
    <>
      {(['hover', 'idle'] as const).map(key => (
        <label key={key}>
          {key === 'hover' ? '悬停' : '离开'}
          <input
            aria-label={key === 'hover' ? '悬停透明度' : '离开透明度'}
            type="range"
            min={minOpacity}
            max={maxOpacity}
            step={opacityStep}
            value={prefs[key]}
            onChange={event => change({ [key]: Number(event.target.value) })}
          />
          <span>{prefs[key]}%</span>
        </label>
      ))}
      <small>在小窗标题栏按 Ctrl 滚动可调整悬停透明度。</small>
    </>
  );
}
function Options({ prefs, change, groups }: Editor & { groups: ViewState['groups'] }) {
  return (
    <>
      <label>
        行情配色
        <select
          value={prefs.palette}
          onChange={event => change({ palette: event.target.value as WindowPrefs['palette'] })}
        >
          {Object.entries(colorNames).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        极简布局
        <select
          value={prefs.direction}
          onChange={event =>
            change({ direction: event.target.value === 'vertical' ? 'vertical' : 'horizontal' })
          }
        >
          <option value="vertical">竖向列表</option>
          <option value="horizontal">横向行情条</option>
        </select>
      </label>
      <label>
        数据来源
        <select value={prefs.source} onChange={event => change({ source: event.target.value })}>
          <option value="watch">自选</option>
          <option value="positions">持仓</option>
          {groups.map(group => (
            <option key={group.id} value={'group:' + group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </label>
      <small>极简模式下右键切换布局和来源，双击行情返回。</small>
    </>
  );
}
function Shortcuts({ prefs, change }: Editor) {
  return (
    <details>
      <summary>全局快捷键</summary>
      <small>输入组合，如 Alt+Q、Ctrl+Shift+F2。可留空停用，临时操作键需保留。</small>
      {hotkeys.map(key => (
        <label key={key}>
          {hotkeyNames[key]}
          <input
            aria-label={hotkeyNames[key]}
            type="text"
            value={prefs.keys[key]}
            maxLength={20}
            spellCheck={false}
            placeholder="已停用"
            onChange={event => change({ keys: { ...prefs.keys, [key]: event.target.value } })}
          />
        </label>
      ))}
    </details>
  );
}

function useAppearance({ state, back }: Props) {
  const tools = state.windowTools;
  const [prefs, set] = useState(tools?.prefs ?? defaultWindowPrefs);
  const [pass, setPass] = useState(!!tools?.passthrough);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (patch: Partial<WindowPrefs>) => set(old => ({ ...old, ...patch }));
  async function save() {
    setBusy(true);
    const keys = Object.fromEntries(
      hotkeys.map(key => [
        key,
        prefs.keys[key]
          .replaceAll(' ', '')
          .toUpperCase()
          .replace('CTRL+', 'Ctrl+')
          .replace('ALT+', 'Alt+')
          .replace('SHIFT+', 'Shift+'),
      ]),
    ) as WindowPrefs['keys'];
    const failure = await run({
      type: 'window-tools',
      action: 'prefs',
      patch: { ...prefs, keys },
      passthrough: pass,
    });
    setBusy(false);
    if (failure) return setError(failure);
    if (pass) show(null);
    else back();
  }
  return { prefs, change, pass, setPass, error, busy, save };
}

export function WindowAppearance(props: Props) {
  const { state, back } = props;
  const { prefs, change, pass, setPass, error, busy, save } = useAppearance(props);
  function reset() {
    change(defaultWindowPrefs);
    setPass(false);
  }
  const conflicts = state.windowTools?.conflicts ?? [];
  return (
    <div className={shell.dialogPage}>
      <div className={css.appearance}>
        <header>
          <button disabled={busy} onClick={back}>
            ‹ 返回
          </button>
          <b>窗口与外观</b>
          <Button size="small" type="primary" loading={busy} onClick={() => void save()}>
            保存
          </Button>
        </header>
        {error && <p role="alert">{error}</p>}
        {conflicts.length > 0 && <p role="alert">快捷键已占用 {conflicts.join('、')}</p>}
        <label>
          窗口置顶
          <Switch checked={prefs.pinned} onChange={pinned => change({ pinned })} />
        </label>
        <label>
          贴边自动收纳
          <Switch checked={prefs.dock} onChange={dock => change({ dock })} />
        </label>
        <label>
          鼠标穿透
          <Switch disabled={state.layout !== 'compact'} checked={pass} onChange={setPass} />
        </label>
        <small>
          穿透仅限小窗和极简模式。按住 {prefs.keys.interact} 操作，点击托盘图标可关闭穿透。重启后关闭。
        </small>
        <label>
          自动透明度
          <Switch checked={prefs.fade} onChange={fade => change({ fade })} />
        </label>
        {prefs.fade && <Opacity prefs={prefs} change={change} />}
        <hr />
        <Options prefs={prefs} change={change} groups={state.groups} />
        <Shortcuts prefs={prefs} change={change} />
        <button onClick={reset}>恢复默认设置</button>
      </div>
    </div>
  );
}
