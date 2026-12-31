import { app, dialog, shell, type BrowserWindow } from 'electron';
import { basename, join } from 'node:path';
import { mkdirSync, statSync } from 'node:fs';
import { chinaClock, type Command, type CommandResult, type Mode } from '@/shared/domain';
import { quantityOf } from '@/shared/positions';
import { dailyBackup, readBackup, restoreBackup, saveBackup, writeAtomic } from '@/main/database/backup';
import { readSetting, writeSetting } from '@/main/database/settings';
import { exportTrades } from '@/main/services/export-trades';
import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';

type Request = Extract<Command, { type: 'data' }>;
const modeNames = { demo: '模拟', live: '实盘' };
const backupFilter = { name: '随笺业务备份', extensions: ['suijian'] };
const backupDirectory = () => join(app.getPath('userData'), 'backups');

async function confirmRestore(window: BrowserWindow) {
  const directory = backupDirectory();
  mkdirSync(directory, { recursive: true });
  const selection = await dialog.showOpenDialog(window, {
    title: '选择随笺备份',
    defaultPath: directory,
    filters: [backupFilter],
    properties: ['openFile'],
  });
  if (selection.canceled) return;
  const data = readBackup(selection.filePaths[0]);
  function describe(mode: Mode) {
    const { profile, profits } = data[mode];
    const held = profile.positions.filter(book => quantityOf(book) > 0).length;
    const trades = profile.positions.reduce((sum, book) => sum + book.trades.length, 0);
    return (
      modeNames[mode] +
      ' · 自选 ' +
      profile.stocks.filter(item => item.pinned).length +
      ' · 分组 ' +
      profile.groups.length +
      ' · 持仓 ' +
      held +
      ' · 流水 ' +
      trades +
      ' · 盈亏 ' +
      profits.length +
      ' 天' +
      (profile.funds ? ' · 资金记录 ' + profile.funds.entries.length + ' 笔' : ' · 未启用资金')
    );
  }
  const time = new Date(data.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['取消', '覆盖并恢复'],
    cancelId: 0,
    defaultId: 0,
    message: '恢复 ' + time + '（北京时间）的备份？',
    detail: [
      describe('demo'),
      describe('live'),
      '',
      '将覆盖模拟和实盘的业务数据，清除删除撤销记录。恢复前会自动备份当前数据。富途授权保持不变。',
    ].join('\n'),
  });
  if (result.response === 1) return data;
}

async function saveFile(window: BrowserWindow, state: MarketState, request: Request) {
  const excel = request.action === 'export';
  if (excel && state.saved.hidePositions) return '请先显示持仓再导出。';
  if (excel && !state.saved.positions.length) return '当前模式暂无流水。';
  const suffix = excel ? 'xlsx' : 'suijian';
  const prefix = excel ? modeNames[state.mode] + '交易流水' : '随笺备份';
  const target = await dialog.showSaveDialog(window, {
    defaultPath: prefix + '-' + chinaClock(Date.now()).date + '.' + suffix,
    filters: [excel ? { name: 'Excel 工作簿', extensions: [suffix] } : backupFilter],
  });
  if (target.canceled || !target.filePath) return;
  const path = target.filePath;
  if (!path.endsWith('.' + suffix) || /^daily-|^before-restore-/i.test(basename(path)))
    return '请使用默认扩展名并避开系统备份文件名。';
  if (!excel) {
    const now = Date.now();
    saveBackup(path, now);
    writeSetting('last-manual-backup', now);
    return '已备份模拟和实盘数据。';
  }
  if (state.mode !== request.mode || state.saved.hidePositions) return '持仓状态已变化，请重试。';
  writeAtomic(path, await exportTrades(state.saved.positions));
  return '已导出' + modeNames[state.mode] + '流水。';
}
async function runAction(request: Request, state: MarketState, market: MarketSession, window: BrowserWindow) {
  switch (request.action) {
    case 'restore': {
      const backup = await confirmRestore(window);
      if (!backup) return;
      if (state.authorizing || window.isDestroyed() || state.mode !== request.mode)
        return '当前状态已变化，请重新恢复。';
      restoreBackup(backupDirectory(), backup);
      try {
        market.setMode(state.mode, 'restore');
      } catch {
        return '数据已恢复，行情刷新失败，请从托盘退出后重启。';
      }
      return '已恢复，原数据保存在备份目录。';
    }
    case 'folder': {
      mkdirSync(backupDirectory(), { recursive: true });
      const error = await shell.openPath(backupDirectory());
      return error ? '无法打开备份目录。' : undefined;
    }
    case 'backup':
    case 'export':
      return await saveFile(window, state, request);
    case 'status':
      return;
    default:
      return '未知数据操作。';
  }
}
export function createDataManager(state: MarketState, market: MarketSession) {
  let automaticAt: number | undefined;
  let busy = false;
  function checkDaily() {
    try {
      automaticAt = dailyBackup(backupDirectory());
      state.backupWarning = undefined;
    } catch {
      state.backupWarning = '自动备份或清理失败，请检查备份目录并手动备份。';
    }
  }
  async function handle(request: Request, window?: BrowserWindow): Promise<CommandResult> {
    if (!window || request.mode !== state.mode) return { error: '请重新打开数据管理。' };
    if (busy) return { error: '请等待上一次操作完成。' };
    busy = true;
    try {
      const notice = await runAction(request, state, market, window);
      const path = join(app.getPath('userData'), 'monitor.sqlite');
      const manualAt = readSetting<number | undefined>('last-manual-backup', undefined);
      return {
        notice,
        dataStatus: { path, bytes: statSync(path).size, automaticAt, manualAt, warning: state.backupWarning },
      };
    } catch {
      return {
        error:
          request.action === 'restore'
            ? '恢复失败，请检查备份版本、完整性和本地写入权限。'
            : '操作失败，请检查存储空间和文件权限。',
      };
    } finally {
      busy = false;
    }
  }
  return { handle, checkDaily, isBusy: () => busy };
}
