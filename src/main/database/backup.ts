import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { chinaClock, type Mode } from '@/shared/domain';
import { defaultDemo, empty, migrate } from './profile';
import {
  clearProfitRows,
  deleteSetting,
  profitRows,
  readSetting,
  transaction,
  writeSetting,
} from './settings';
import { backupSchema, type Backup } from './backup-schema';

const retentionDays = 30;
const millisecondsPerDay = 86400000;
const maxBytes = 64 * 1024 * 1024;
const dailyName = /^daily-(\d{4}-\d{2}-\d{2})\.suijian$/;
export function writeAtomic(path: string, content: Buffer | string) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, content, { flag: 'wx', flush: true });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
function readAccount(mode: Mode) {
  const profile = migrate(readSetting(mode, mode === 'demo' ? defaultDemo : empty));
  const profits = profitRows(mode).map(row => JSON.parse(String(row.value)) as unknown);
  return { profile, profits };
}
function checksum(data: unknown) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
export function saveBackup(path: string, createdAt = Date.now()) {
  const data = backupSchema.parse({
    version: 1,
    createdAt,
    demo: readAccount('demo'),
    live: readAccount('live'),
  });
  const content = JSON.stringify({ data, checksum: checksum(data) });
  if (Buffer.byteLength(content) > maxBytes) throw new Error('备份超出大小限制。');
  writeAtomic(path, content);
}
export function readBackup(path: string): Backup {
  if (!path.endsWith('.suijian') || statSync(path).size > maxBytes) throw new Error('无效备份。');
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (
    !file ||
    typeof file !== 'object' ||
    !('data' in file) ||
    !('checksum' in file) ||
    file.checksum !== checksum(file.data)
  )
    throw new Error('备份校验失败。');
  return backupSchema.parse(file.data);
}
export function restoreBackup(directory: string, backup: Backup) {
  mkdirSync(directory, { recursive: true });
  const protection = join(directory, 'before-restore-' + Date.now() + '-' + randomUUID() + '.suijian');
  transaction(() => {
    saveBackup(protection);
    readBackup(protection);
    for (const mode of ['demo', 'live'] as const) {
      const { profile, profits } = backup[mode];
      writeSetting(mode, profile);
      clearProfitRows(mode);
      for (const entry of profits) writeSetting('profit-' + mode + '-' + entry.day, entry);
      deleteSetting('undo-' + mode);
    }
  });
  return protection;
}
export function dailyBackup(directory: string, now = Date.now()) {
  mkdirSync(directory, { recursive: true });
  const day = chinaClock(now).date;
  const path = join(directory, 'daily-' + day + '.suijian');
  if (!existsSync(path)) saveBackup(path, now);
  const backup = readBackup(path);
  if (chinaClock(backup.createdAt).date !== day) throw new Error('当日备份日期异常。');
  const cutoff = Date.parse(day) - (retentionDays - 1) * millisecondsPerDay;
  for (const file of readdirSync(directory, { withFileTypes: true })) {
    const date = dailyName.exec(file.name)?.[1];
    if (!date || !file.isFile() || !(Date.parse(date) < cutoff)) continue;
    const oldPath = join(directory, file.name);
    if (chinaClock(readBackup(oldPath).createdAt).date === date) rmSync(oldPath);
  }
  return backup.createdAt;
}
