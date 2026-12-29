import { lstatSync, mkdirSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';

export class ProfileMigrationError extends Error {}

function directoryExists(path: string) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry && !entry.isDirectory())
    throw new ProfileMigrationError('数据目录路径被文件或链接占用，请检查后再启动。');
  return !!entry;
}

export function prepareProfileDirectory(root: string, checkLegacyInstance: (path: string) => boolean) {
  const current = join(root, '随笺');
  const legacy = join(root, 'A股盯盘');
  if (
    directoryExists(current) &&
    lstatSync(join(current, 'monitor.sqlite'), { throwIfNoEntry: false })?.isFile()
  )
    return current;
  if (!directoryExists(legacy)) {
    mkdirSync(current, { recursive: true });
    return current;
  }
  if (!checkLegacyInstance(legacy)) throw new ProfileMigrationError('请先从托盘退出旧版，再启动随笺。');
  if (directoryExists(current)) {
    if (readdirSync(current).length)
      throw new ProfileMigrationError(
        '随笺目录已有文件但缺少数据库。为避免覆盖，已暂停迁移，请检查新旧数据目录。',
      );
    // Electron 可能已为产品名预建空目录。非递归删除保证不会移除其中的文件。
    rmdirSync(current);
  }
  try {
    renameSync(legacy, current);
  } catch {
    throw new ProfileMigrationError('无法迁移数据目录，请从托盘退出旧版并检查目录权限后再试。');
  }
  return current;
}
