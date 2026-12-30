import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { saveBackup, readBackup } from '../database/backup';
import { validInstaller } from './download';
import { installerName, newer, UpdateError, verifyManifest, type Manifest } from './manifest';

export function protectData(directory: string) {
  try {
    mkdirSync(directory, { recursive: true });
    const path = join(directory, 'before-update-' + Date.now() + '-' + randomUUID() + '.suijian');
    saveBackup(path);
    readBackup(path);
  } catch {
    throw new UpdateError('升级前备份或回读失败，已停止安装。请检查磁盘空间和数据目录权限。');
  }
}

export function cleanDownloads(directory: string, current: string) {
  mkdirSync(directory, { recursive: true });
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const match = /^Suijian-(\d{1,8}\.\d{1,8}\.\d{1,8})-win-x64-Setup\.exe(?:\.part)?$/.exec(entry.name);
    if (match && entry.isFile() && !newer(match[1], current))
      rmSync(join(directory, entry.name), { force: true });
  }
}

export function installerArgs(pid: number, appDirectory: string, restart: boolean) {
  return [
    '/VERYSILENT',
    '/SUPPRESSMSGBOXES',
    '/NORESTART',
    '/NOCLOSEAPPLICATIONS',
    '/DIR=' + appDirectory,
    '/SUIJIANPID=' + pid,
    '/SUIJIANRESTART=' + (restart ? '1' : '0'),
  ];
}

// Inno 自身作为独立进程，先等旧进程释放文件锁，再执行安装。
export async function startInstaller(path: string, restart: boolean) {
  const child = spawn(path, installerArgs(process.pid, dirname(process.execPath), restart), {
    stdio: 'ignore',
    detached: true,
    windowsHide: true,
    cwd: dirname(path),
  });
  await new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new UpdateError('无法启动安装程序，请手动下载安装。')));
    child.once('spawn', resolve);
  });
  child.unref();
}

export async function verifyForInstall(
  directory: string,
  input: Manifest,
  current: string,
  signal: AbortSignal,
) {
  const manifest = verifyManifest(input, current);
  const path = join(directory, installerName(manifest.version));
  if (!(await validInstaller(path, manifest, signal))) {
    rmSync(path, { force: true });
    throw new UpdateError('安装包已损坏或丢失，请重新下载。');
  }
  return path;
}
