import { useEffect, useRef, useState } from 'react';
import { chinaClock, type GroupSeries, type Mode } from '@/shared/domain';

const PARALLEL = 2;
const REFRESH_MS = 60_000;
const BATCH_GAP_MS = 250;
interface Snapshot {
  key: string;
  series: Record<string, GroupSeries>;
  failures: Record<string, string>;
}
type Item = { symbol: string; data?: GroupSeries; error?: string };
type Kind = GroupSeries['kind'];

async function readSeries(symbol: string, kind: Kind, mode: Mode, refresh: boolean): Promise<Item> {
  try {
    const result = await window.desktop.run({ type: 'group-series', symbol, kind, mode, refresh });
    return result.groupSeries?.kind === kind
      ? { symbol, data: result.groupSeries }
      : { symbol, error: result.error || '缺少行情' };
  } catch {
    return { symbol, error: '行情请求失败，请稍后重试' };
  }
}

function merge(snapshot: Snapshot, items: Item[]): Snapshot {
  const series = Object.fromEntries(
    items.flatMap(item => (item.data ? [[item.symbol, item.data] as const] : [])),
  );
  const failures = Object.fromEntries(
    items.flatMap(item => (item.error ? [[item.symbol, item.error] as const] : [])),
  );
  const completed = new Set(items.map(item => item.symbol));
  const previous = Object.entries(snapshot.failures).filter(([symbol]) => !completed.has(symbol));
  return {
    ...snapshot,
    series: { ...snapshot.series, ...series },
    failures: { ...Object.fromEntries(previous), ...failures },
  };
}

interface Source {
  symbols: string[];
  mode: Mode;
  kind: Kind;
  session: string;
  active: boolean;
  authorized: boolean;
}
export function useGroupSeries({ symbols, mode, kind, session, active, authorized }: Source) {
  const ids = symbols.join(',');
  const key = [mode, authorized, session, kind, chinaClock(Date.now()).date].join('/');
  const [snapshot, setSnapshot] = useState<Snapshot>({ key, series: {}, failures: {} });
  const lastRefresh = useRef(0);
  const [revision, reload] = useState(0);
  useEffect(() => {
    const queue = ids ? ids.split(',') : [];
    if (!queue.length) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    let loading = false;
    const manual = revision !== lastRefresh.current;
    lastRefresh.current = revision;
    async function load(index = 0, refresh = false) {
      if (document.hidden || cancelled || loading) return;
      loading = true;
      const batch = queue.slice(index, index + PARALLEL);
      const items = await Promise.all(batch.map(symbol => readSeries(symbol, kind, mode, refresh)));
      loading = false;
      if (cancelled) return;
      setSnapshot(previous =>
        merge(previous.key === key ? previous : { key, series: {}, failures: {} }, items),
      );
      const next = index + batch.length;
      if (next < queue.length) timer = setTimeout(() => void load(next, refresh), BATCH_GAP_MS);
      else if (active && kind === 'intraday') timer = setTimeout(() => void load(), REFRESH_MS);
    }
    function resume() {
      clearTimeout(timer);
      if (!document.hidden) void load();
    }
    document.addEventListener('visibilitychange', resume);
    void load(0, manual);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [key, ids, mode, kind, active, revision]);
  const series = snapshot.key === key ? snapshot.series : {};
  const failures = Object.fromEntries(
    Object.entries(snapshot.key === key ? snapshot.failures : {}).filter(([symbol]) =>
      symbols.includes(symbol),
    ),
  );
  const pending = symbols.filter(symbol => !series[symbol] && !failures[symbol]).length;
  return { series, failures, pending, refresh: () => reload(value => value + 1) };
}
