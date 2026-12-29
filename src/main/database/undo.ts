import { createHash, randomUUID } from 'node:crypto';
import type { Mode, UndoInfo } from '@/shared/domain';
import type { PositionCommand, PositionBook } from '@/shared/positions';
import { validateTrades } from '@/shared/positions';
import { readSetting, writeSetting, deleteSetting } from './settings';

interface UndoRecord {
  info: UndoInfo;
  book: PositionBook;
  index: number;
  remainingHash: string;
}
function ledgerHash(books: PositionBook[]) {
  return createHash('sha256').update(JSON.stringify(books)).digest('hex');
}
// 旧版共用数据库，但写入流水不会清除新版的撤销记录。
function currentUndo(mode: Mode, books: PositionBook[]) {
  const record = readSetting<UndoRecord | null>('undo-' + mode, null);
  return record && record.remainingHash === ledgerHash(books) ? record : undefined;
}
export function readUndo(mode: Mode, books: PositionBook[]) {
  return currentUndo(mode, books)?.info;
}
export function saveUndo(
  input: PositionCommand,
  before: PositionBook[],
  after: PositionBook[],
  symbol: string,
) {
  const key = 'undo-' + input.mode;
  if (input.action !== 'delete' && input.action !== 'delete-trade') {
    deleteSetting(key);
    return;
  }
  const index = before.findIndex(item => item.symbol === symbol);
  const book = before[index];
  const info = { id: randomUUID(), symbol, count: input.action === 'delete' ? book.trades.length : 1 };
  writeSetting(key, { info, book, index, remainingHash: ledgerHash(after) } satisfies UndoRecord);
  return info;
}
export function undoDeletion(mode: Mode, symbol: string, id: string, books: PositionBook[]) {
  const record = currentUndo(mode, books);
  if (!record || record.info.id !== id || record.book.symbol !== symbol)
    throw new Error('撤销已失效，请刷新流水。');
  validateTrades(record.book.trades);
  const others = books.filter(item => item.symbol !== symbol);
  return others.toSpliced(record.index, 0, record.book);
}
