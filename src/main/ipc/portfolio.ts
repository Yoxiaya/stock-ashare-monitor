import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';
import { saveUndo, undoDeletion } from '@/main/database/undo';
import { profits } from '@/main/services/profit';
import { adjustProfitFee, changeBooks, positionFields, quantityOf } from '@/shared/positions';
import { pruneStocks } from '@/main/services/subscriptions';
import { randomUUID } from 'node:crypto';
import { chinaClock, normalizeSymbol } from '@/shared/domain';
import type { Command, Mode, ViewState } from '@/shared/domain';
import { writeSetting, transaction } from '@/main/database/settings';
import { type Saved, sample } from '@/main/database/profile';

export function updatePreferences(
  input: Extract<Command, { type: 'position-prefs' | 'position-privacy' }>,
  mode: Mode,
  saved: Saved,
) {
  switch (input.type) {
    case 'position-prefs': {
      const prefs = input.prefs;
      if (
        input.mode !== mode ||
        typeof prefs?.daily !== 'boolean' ||
        (prefs.sort !== null &&
          (!positionFields.includes(prefs.sort?.key) || typeof prefs.sort?.desc !== 'boolean'))
      ) {
        throw new Error('无法识别持仓排序。');
      }
      const clean = {
        daily: prefs.daily,
        sort: prefs.sort && { key: prefs.sort.key, desc: prefs.sort.desc },
      };
      writeSetting(mode, { ...saved, positionPrefs: clean });
      saved.positionPrefs = clean;

      return;
    }
    case 'position-privacy':
      if (input.mode !== mode || typeof input.hidden !== 'boolean') throw new Error('请重新打开持仓页面。');
      writeSetting(mode, { ...saved, hidePositions: input.hidden });
      saved.hidePositions = input.hidden;

      return;
  }
}
function prepareProfile(saved: Saved, positions: Saved['positions'], symbol: string) {
  const original = positions.find(item => item.symbol === symbol);
  const stock = saved.stocks.find(item => item.symbol === symbol);
  const held = original && quantityOf(original) > 0;
  const name = original?.name || stock?.name || sample.find(item => item.symbol === symbol)?.name || '';
  const book = held ? { ...original, name } : original;
  const stocks =
    held && !stock
      ? [...saved.stocks, { symbol, name, pinned: false }]
      : saved.stocks.map(item => (held && item === stock && !item.name ? { ...item, name } : item));
  const profile = {
    ...saved,
    stocks,
    positions: positions.map(item => (item === original && book ? book : item)),
  };
  const removed = pruneStocks(profile);
  return { profile, book, removed, added: held && !stock };
}

export function updatePortfolio(
  input: Extract<Command, { type: 'position' }>,
  mode: Mode,
  saved: Saved,
  quotes: ViewState['quotes'],
  profits: ViewState['profits'],
) {
  if (input.mode !== mode || typeof input.symbol !== 'string') throw new Error('请重新打开持仓页面。');
  const symbol = normalizeSymbol(input.symbol);
  const positions =
    input.action === 'undo'
      ? undoDeletion(mode, symbol, input.undoId, saved.positions)
      : changeBooks(saved.positions, input, Date.now(), randomUUID(), quotes[symbol]);
  const { profile, book, removed, added } = prepareProfile(saved, positions, symbol);
  const editId = input.action === 'record' ? input.editId : undefined;
  const old = saved.positions.find(b => b.symbol === symbol)?.trades.find(t => t.id === editId);
  const next = book?.trades.find(t => t.id === editId);
  const archived = old && profits[old.day];
  const corrected = archived && old && next ? adjustProfitFee(archived, symbol, old, next) : undefined;

  let undo: ViewState['undo'];
  try {
    undo = transaction(() => {
      if (corrected && corrected !== archived)
        writeSetting('profit-' + mode + '-' + corrected.day, corrected);

      writeSetting(mode, profile);
      return saveUndo(input, saved.positions, profile.positions, symbol);
    });
    if (corrected) profits[corrected.day] = corrected;
  } catch {
    throw new Error('持仓保存失败，请检查本地存储。');
  }
  const feeOnly =
    old && next && old.kind === next.kind && old.quantity === next.quantity && old.price === next.price;

  return {
    profile,
    undo,
    removed,
    recalculate:
      !feeOnly && (!old || old.day === chinaClock(Date.now()).date || old.quantity !== next?.quantity),
    simulateSymbol: mode === 'demo' && added ? symbol : undefined,
  };
}

export function handlePortfolio(
  input: Extract<Command, { type: 'position' | 'position-prefs' | 'position-privacy' }>,
  state: MarketState,
  market: MarketSession,
) {
  if (input.type !== 'position') return updatePreferences(input, state.mode, state.saved);
  const update = updatePortfolio(input, state.mode, state.saved, state.quotes, profits);
  state.saved = update.profile;
  state.undo = update.undo;
  if (input.action === 'locate') return;
  market.forgetSymbols(update.removed);
  market.recordProfit(update.recalculate);
  if (update.simulateSymbol) market.simulate(update.simulateSymbol);
  market.syncSymbols();
}
