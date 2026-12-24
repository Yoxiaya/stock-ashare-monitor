import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';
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
export function updatePortfolio(
  input: Extract<Command, { type: 'position' }>,
  mode: Mode,
  saved: Saved,
  quotes: ViewState['quotes'],
  profits: ViewState['profits'],
) {
  if (input.mode !== mode || typeof input.symbol !== 'string') throw new Error('请重新打开持仓页面。');
  const symbol = normalizeSymbol(input.symbol);
  const positions = changeBooks(saved.positions, input, Date.now(), randomUUID(), quotes[symbol]);
  const book = positions.find(item => item.symbol === symbol);
  const stocks = saved.stocks.map(stock => ({ ...stock }));
  const stock = stocks.find(item => item.symbol === symbol);
  if (book && quantityOf(book)) {
    book.name ||= stock?.name || sample.find(item => item.symbol === symbol)?.name || '';
    if (!stock) stocks.push({ symbol, name: book.name, pinned: false });
    else if (!stock.name) stock.name = book.name;
  }
  const before = saved;
  const editId = input.action === 'record' ? input.editId : undefined;
  const old = before.positions.find(b => b.symbol === symbol)?.trades.find(t => t.id === editId);
  const next = book?.trades.find(t => t.id === editId);
  const archived = old && profits[old.day];
  const corrected = archived && old && next ? adjustProfitFee(archived, symbol, old, next) : undefined;

  const profile = { ...before, positions, stocks };
  const removed = pruneStocks(profile);
  try {
    transaction(() => {
      if (corrected && corrected !== archived)
        writeSetting('profit-' + mode + '-' + corrected.day, corrected);

      writeSetting(mode, profile);
    });
    if (corrected) profits[corrected.day] = corrected;
  } catch {
    throw new Error('持仓保存失败，请检查本地存储。');
  }
  const feeOnly =
    old && next && old.kind === next.kind && old.quantity === next.quantity && old.price === next.price;

  return {
    profile,
    removed,
    recalculate:
      !feeOnly && (!old || old.day === chinaClock(Date.now()).date || old.quantity !== next?.quantity),
    simulateSymbol: mode === 'demo' && book && !stock && quantityOf(book) ? symbol : undefined,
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
  market.forgetSymbols(update.removed);
  market.recordProfit(update.recalculate);
  if (update.simulateSymbol) market.simulate(update.simulateSymbol);
  market.syncSymbols();
}
