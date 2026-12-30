import { createMainWindow } from '@/main/window/main-window';
import { app, dialog, BrowserWindow, Tray } from 'electron';
import { prepareProfileDirectory, ProfileMigrationError } from './database/profile-directory';
import { join } from 'node:path';
import { openSettings } from '@/main/database/settings';
import { restoreAuthorization } from '@/main/services/auth';
import { createTray } from '@/main/window/tray';
import { appId, development, displayName, iconPath, toastClsid } from '@/main/window/identity';
import { createApplication } from './application';
function checkLegacyInstance(path: string) {
  app.setPath('userData', path);
  if (!app.requestSingleInstanceLock()) return false;
  app.releaseSingleInstanceLock();
  return true;
}
function configureProfile() {
  // 在申请单实例锁前统一到打包版目录，避免两个进程用各自的内存快照覆盖同一份数据。
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    const profile = prepareProfileDirectory(app.getPath('appData'), checkLegacyInstance);
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);
  }
}
function createLifecycle() {
  let window: BrowserWindow | undefined;
  let tray: Tray | undefined;
  let isQuitting = false;
  let runtime: ReturnType<typeof createApplication> | undefined;
  function showWindow() {
    if (!window || window.isDestroyed()) return;
    runtime?.windows.recover();
    window.show();
    if (window.isMinimized()) window.restore();
    window.focus();
  }
  function start() {
    if (isQuitting) return;
    runtime = createApplication(() => window);
    window = createMainWindow(
      displayName,
      iconPath,
      development,
      showWindow,
      runtime.clearProbe,
      () => isQuitting,
    );
    runtime.windows.start(window);
    tray = createTray(iconPath, displayName, showWindow, () => runtime?.updates.quitFromTray());
  }
  function stop() {
    isQuitting = true;
    tray?.destroy();
    runtime?.stop();
  }
  return { start, stop, showWindow };
}

export async function bootstrap() {
  configureProfile();
  if (!app.requestSingleInstanceLock()) {
    if (development) process.stdout.write('[dev] 随笺已在运行。请先从托盘退出，再运行 npm run dev。\n');
    app.quit();
    return;
  }
  app.setAppUserModelId(appId);
  if (process.platform === 'win32') app.setToastActivatorCLSID(toastClsid);
  const lifecycle = createLifecycle();
  app.on('second-instance', lifecycle.showWindow);
  app.once('before-quit', lifecycle.stop);
  await app.whenReady();
  openSettings(join(app.getPath('userData'), 'monitor.sqlite'));

  await restoreAuthorization();
  lifecycle.start();
}

export function reportStartupError(error: unknown) {
  dialog.showErrorBox(
    '随笺启动失败',
    error instanceof ProfileMigrationError ? error.message : '请检查本地数据目录及访问权限，稍后重试。',
  );
  app.quit();
}
