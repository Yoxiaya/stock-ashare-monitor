import { useEffect, useState } from 'react';
import { chinaClock, type IntradayPoint, type Mode, type ViewState } from '@/shared/domain';
import { matchTradeMinutes, type TradeKind } from '@/shared/positions';
import type { Editor } from './portfolio-model';

const lookupDelayMs = 350;
const lookupTimeoutMs = 4000;
interface Lookup {
  key: string;
  points: IntradayPoint[];
  error?: string;
}
function useMinutes(mode: Mode, symbol: string, date: string, enabled: boolean, revision: number) {
  const key = [mode, symbol, date, revision].join(':');
  const [lookup, setLookup] = useState<Lookup>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function load() {
      try {
        const result = await window.desktop.run({
          type: 'detail-chart',
          resource: 'historical-intraday',
          symbol,
          date,
          matchMode: mode,
        });
        if (!active) return;
        const points = result.intraday?.date === date ? result.intraday.points : [];
        setLookup({ key, points, error: result.error || (!points.length ? '暂无分钟行情' : undefined) });
      } catch {
        if (active) setLookup({ key, points: [], error: '分钟行情查询失败' });
      } finally {
        clearTimeout(timeout);
      }
    }
    const timer = setTimeout(() => void load(), lookupDelayMs);
    const timeout = setTimeout(() => {
      active = false;
      setLookup(current => (current?.key === key ? current : { key, points: [], error: '分钟行情查询超时' }));
    }, lookupTimeoutMs);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [key, mode, symbol, date, enabled]);
  return enabled && lookup?.key === key ? lookup : undefined;
}
export function useTradeTiming(
  state: ViewState,
  editor: Editor,
  kind: TradeKind,
  code: string,
  price: number | null,
) {
  const { trade } = editor;
  const [time, setTime] = useState('');
  const [revision, reload] = useState(editor.timeMode === 'match' ? 1 : 0);
  const [choice, select] = useState<{ key: string; at: number | null }>();
  const day = trade?.day ?? chinaClock(Date.now()).date;
  const enabled = kind !== 'opening' && !!code && !!price && (!trade || revision > 0);
  const lookup = useMinutes(state.mode, code, day, enabled, revision);
  const key = [day, code, kind, price, revision].join(':');
  const cutoff = trade?.recordedAt ?? trade?.at ?? Date.now();
  const matches = (points: IntradayPoint[]) => matchTradeMinutes(points, day, price ?? 0, cutoff);
  const minutes = matches(lookup?.points ?? []);
  const candidates = minutes.length ? minutes : enabled && lookup ? matches(state.series[code] ?? []) : [];
  const selected = choice?.key === key ? choice.at : candidates[0]?.t;
  const estimatedAt =
    !time && enabled && selected && candidates.some(point => point.t === selected) ? selected : undefined;
  function rematch() {
    setTime('');
    reload(value => value + 1);
  }
  function choose(at: number | null) {
    setTime('');
    select({ key, at });
  }
  return {
    time,
    setTime,
    estimatedAt,
    choose,
    rematch,
    candidates,
    enabled,
    loading: enabled && !lookup && !time && !(choice?.key === key && choice.at === null),
    error: lookup?.error,
    sampled: !minutes.length && !!candidates.length,
  };
}
