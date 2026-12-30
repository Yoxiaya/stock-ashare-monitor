import { app, BrowserWindow, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Command } from '@/shared/domain';

import { appId, development, displayName, toastClsid } from '@/main/window/identity';

export function handleWindow(
  input: Extract<Command, { type: 'close-window' | 'notification-shortcut' }>,
  window: BrowserWindow | undefined,
) {
  switch (input.type) {
    case 'close-window':
      window?.close();
      return;
    case 'notification-shortcut': {
      if (process.platform !== 'win32') throw new Error('此设置仅适用于 Windows。');
      const programs = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
      mkdirSync(programs, { recursive: true });
      const shortcutName = displayName + '.lnk';
      const written = shell.writeShortcutLink(join(programs, shortcutName), 'create', {
        target: process.execPath,
        cwd: app.isPackaged ? dirname(process.execPath) : app.getAppPath(),
        icon: app.isPackaged ? process.execPath : join(__dirname, 'icon.ico'),
        iconIndex: 0,
        args: app.isPackaged
          ? ''
          : '"' + app.getAppPath() + '"' + (development ? ' --ashare-monitor-dev' : ''),
        description: displayName,
        appUserModelId: appId,
        toastActivatorClsid: toastClsid,
      });
      if (!written) throw new Error('无法创建 Windows 开始菜单快捷方式。');
      return;
    }
  }
}
