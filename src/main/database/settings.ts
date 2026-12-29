import { DatabaseSync } from 'node:sqlite';
import type { Mode } from '@/shared/domain';

let db: DatabaseSync;
export function openSettings(path: string) {
  db = new DatabaseSync(path);
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
}
export function readSetting<T>(key: string, fallback: T): T {
  const record = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return typeof record?.value === 'string' ? (JSON.parse(record.value) as T) : fallback;
}

export function writeSetting(key: string, value: unknown) {
  db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

export function clearProfitRows(mode: Mode) {
  db.prepare('DELETE FROM settings WHERE key GLOB ?').run('profit-' + mode + '-*');
}
export function profitRows(mode: Mode) {
  return db.prepare('SELECT value FROM settings WHERE key GLOB ?').all('profit-' + mode + '-*');
}
export function deleteSetting(key: string) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}
export function transaction<T>(write: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
