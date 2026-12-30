import { app, dialog, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readSetting, writeSetting, deleteSetting } from '../database/settings';
import { development } from '../window/identity';
import { settingsFrom } from './preferences';
import { RELEASE_PAGE, UpdateError } from './manifest';
import { protectData, startInstaller } from './install';
import { UpdateManager } from './manager';

const SETTINGS_KEY = 'update-preferences';
const CACHE_KEY = 'update-manifest';
export function createUpdates(publish: () => void, isBusy: () => boolean) {
  const root = app.getPath('userData');
  const supported =
    app.isPackaged &&
    !development &&
    process.platform === 'win32' &&
    process.arch === 'x64' &&
    existsSync(join(app.getAppPath(), 'installed-x64'));
  return new UpdateManager({
    current: app.getVersion(),
    supported,
    directory: join(root, 'updates'),
    settings: supported ? settingsFrom(readSetting(SETTINGS_KEY, {})) : settingsFrom({}),
    publish,
    save: settings => writeSetting(SETTINGS_KEY, settings),
    cached: () => readSetting<unknown>(CACHE_KEY, null),
    cache: manifest => (manifest ? writeSetting(CACHE_KEY, manifest) : deleteSetting(CACHE_KEY)),
    openRelease: () => shell.openExternal(RELEASE_PAGE),
    prepare: () => {
      if (isBusy()) throw new UpdateError('请等待数据管理操作完成后再更新。');
      protectData(join(root, 'backups'));
    },
    launch: startInstaller,
    quit: () => app.quit(),
    failedExit: message => {
      dialog.showErrorBox('随笺未安装更新', message);
      app.quit();
    },
  });
}
