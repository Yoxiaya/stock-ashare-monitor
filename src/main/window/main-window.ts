import { dialog, app, BrowserWindow, Menu, shell } from 'electron';
import { watch } from 'node:fs';
import { join } from 'node:path';
import { compactSize } from './layout';
function watchDevelopmentWindow(window: BrowserWindow) {
  let reload: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(__dirname, { persistent: false }, (_event, file) => {
    if (file === '.electron-quit') app.quit();
    if (file === '.electron-reload') {
      clearTimeout(reload);
      reload = setTimeout(() => {
        if (window && !window.isDestroyed()) window.webContents.reloadIgnoringCache();
      }, 50);
    }
  });
  app.once('before-quit', () => {
    clearTimeout(reload);
    watcher.close();
  });
}

export function createMainWindow(
  displayName: string,
  iconPath: string,
  development: boolean,
  showWindow: () => void,
  clearProbe: () => void,
  isQuitting: () => boolean,
) {
  const window = new BrowserWindow({
    title: displayName,
    ...compactSize,
    frame: false,
    icon: iconPath,
    show: false,
    backgroundColor: '#282C34',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  window.on('page-title-updated', event => event.preventDefault());
  window.webContents.on('did-start-loading', () => clearProbe());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'https://www.tradingview.com/') {
      void shell.openExternal(url).catch(() => dialog.showErrorBox('打开链接失败', '请检查系统默认浏览器。'));
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('hide', () => clearProbe());
  window.on('close', event => {
    if (!isQuitting()) {
      event.preventDefault();
      window?.hide();
    }
  });
  window.once('ready-to-show', showWindow);
  void window.loadFile(join(__dirname, 'index.html')).catch(() => {
    if (window.isDestroyed()) return;
    dialog.showErrorBox('界面加载失败', '请检查应用文件是否完整。');
    app.quit();
  });
  if (development) watchDevelopmentWindow(window);
  return window;
}
