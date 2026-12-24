import { chinaClock, quotePermissionDenied, type Quote, type ViewState } from '@/shared/domain';
import type { Saved } from '@/main/database/profile';
import type { QuoteProvider } from '@/main/providers/quote-provider';
import { heldSymbols, subscriptionTargets } from './subscriptions';
import { quotePolling } from './market-client';

interface SnapshotContext extends Pick<ViewState, 'mode' | 'connection' | 'subscriptions' | 'quotes'> {
  saved: Saved;
  visible: boolean;
  groupsPageVisible: boolean;
  active: boolean;
  sessionDate: string;
  tradingDay: boolean | null;
}

export function createSnapshotScheduler(
  feed: QuoteProvider,
  context: () => SnapshotContext,
  acceptQuote: (quote: Quote, push: boolean) => void,
  saveNames: () => void,
) {
  const groupSnapshotAt = new Map<string, number>();
  const groupSnapshotInterval = 15_000;
  let groupSnapshotPending = false;

  let snapshotPending = false;
  let nextCloseQuery = 0;

  async function refreshClosingQuotes() {
    const { connection, sessionDate, tradingDay, saved, quotes } = context();
    const now = Date.now();
    const today = chinaClock(now);
    if (
      today.weekend ||
      today.minute < 900 ||
      now < nextCloseQuery ||
      snapshotPending ||
      connection.phase !== 'connected' ||
      !quotePolling.ready(now) ||
      (today.date === sessionDate && tradingDay === false)
    )
      return;
    const due = heldSymbols(saved).filter(symbol => {
      const q = quotes[symbol];
      return !q || chinaClock(q.at).date !== today.date || chinaClock(q.at).minute < 900;
    });
    if (!due.length) return;
    nextCloseQuery = now + (today.minute < 905 ? 30000 : 1800000);
    snapshotPending = true;
    try {
      await backfill(due.slice(0, 400));
    } finally {
      snapshotPending = false;
    }
  }

  async function backfill(symbols: string[], fallback = false): Promise<boolean> {
    if (!symbols.length) return true;
    if (!quotePolling.ready(Date.now())) return false;
    const group = context().saved;
    try {
      const snapshots = await feed.getSnapshots(symbols);
      const { mode, saved, subscriptions } = context();
      if (mode !== 'live' || saved !== group) return false;
      let namesUpdated = false;
      for (const { symbol, name, quote } of snapshots) {
        if (fallback && subscriptions[symbol] !== quotePermissionDenied) continue;
        const stock = saved.stocks.find(item => item.symbol === symbol);
        if (stock && !stock.name && name) {
          stock.name = name;
          namesUpdated = true;
        }
        if (quote) acceptQuote(quote, false);
      }
      if (namesUpdated) {
        saveNames();
      }
      return true;
    } catch {
      return false;
    }
  }

  async function refreshDeniedQuotes() {
    const { mode, connection, saved, subscriptions } = context();
    if (mode !== 'live' || connection.phase !== 'connected' || snapshotPending) return;
    const now = Date.now();
    const symbols = quotePolling.take(subscriptions, context().active, now);
    if (!symbols.length) return;
    const group = saved;
    snapshotPending = true;
    try {
      const succeeded = await backfill(symbols, true);
      if (!succeeded && context().saved === group) quotePolling.failed(symbols, now, Date.now());
    } finally {
      snapshotPending = false;
    }
  }

  // 分组页可见时，为仅存在于分组的股票按需查询快照；离开页面即停止额外刷新。已订阅的股票直接复用现有行情。
  async function refreshGroupQuotes() {
    const { mode, connection, saved, groupsPageVisible, visible } = context();
    if (mode !== 'live' || connection.phase !== 'connected' || !groupsPageVisible || groupSnapshotPending)
      return;
    if (!visible) return;
    const subscribed = new Set(subscriptionTargets(saved));
    const needed = [...new Set(saved.groups.flatMap(({ symbols }) => symbols))].filter(
      symbol => !subscribed.has(symbol),
    );
    const now = Date.now();
    if (!quotePolling.ready(now)) return;
    const due = needed.filter(symbol => (groupSnapshotAt.get(symbol) ?? 0) <= now).slice(0, 400);
    if (!due.length) return;
    for (const symbol of due) groupSnapshotAt.set(symbol, now + groupSnapshotInterval);
    const group = saved;
    groupSnapshotPending = true;
    try {
      const succeeded = await backfill(due);
      if (!succeeded && context().saved === group) {
        for (const symbol of due) {
          if (groupSnapshotAt.get(symbol) === now + groupSnapshotInterval)
            groupSnapshotAt.set(symbol, Date.now() + 60_000);
        }
      }
    } finally {
      groupSnapshotPending = false;
    }
  }

  return {
    backfill,
    refreshDeniedQuotes,
    refreshGroupQuotes,
    refreshClosingQuotes,
    forget(symbol: string) {
      groupSnapshotAt.delete(symbol);
    },
    reset() {
      nextCloseQuery = 0;
      groupSnapshotAt.clear();
    },
  };
}
