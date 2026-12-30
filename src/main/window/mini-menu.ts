import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { Group } from '@/shared/domain';
import type { WindowAction, WindowTools } from '@/shared/window-prefs';

export function showMiniMenu(
  window: BrowserWindow,
  tools: WindowTools,
  groups: Group[],
  send: (input: WindowAction) => void,
  close: () => void,
) {
  const { prefs } = tools;
  const sources = [
    { id: 'watch', name: '自选' },
    { id: 'positions', name: '持仓' },
    ...groups.map(group => ({ id: 'group:' + group.id, name: group.name })),
  ];
  const selected = sources.some(item => item.id === prefs.source) ? prefs.source : 'watch';
  const submenu = sources.map<MenuItemConstructorOptions>(({ id, name }) => ({
    label: name.replaceAll('&', '&&'),
    type: 'radio',
    checked: id === selected,
    click: () => send({ action: 'prefs', patch: { source: id } }),
  }));
  const horizontal = prefs.direction === 'horizontal';
  const menu = Menu.buildFromTemplate([
    { label: '恢复小窗', click: () => send({ action: 'mini' }) },
    {
      label: horizontal ? '切换为竖向列表' : '切换为横向行情条',
      click: () => send({ action: 'prefs', patch: { direction: horizontal ? 'vertical' : 'horizontal' } }),
    },
    { label: '数据来源', submenu },
    { type: 'separator' },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: prefs.pinned,
      click: () => send({ action: 'prefs', patch: { pinned: !prefs.pinned } }),
    },
    {
      label: '鼠标穿透（托盘可关闭）',
      type: 'checkbox',
      checked: tools.passthrough,
      click: () => send({ action: 'passthrough', enabled: !tools.passthrough }),
    },
    { label: '隐藏到托盘', click: () => window.hide() },
  ]);
  menu.popup({ window, callback: close });
}
