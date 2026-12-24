import { useEffect, useState } from 'react';
import type { IntradaySeries } from '@/shared/domain';

export function useHistoricalIntraday(symbol: string) {
  const [date, setDate] = useState('');
  const [series, setSeries] = useState<IntradaySeries | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!date) return;
    let active = true;
    async function loadDay() {
      try {
        const result = await window.desktop.run({
          type: 'detail-chart',
          resource: 'historical-intraday',
          symbol,
          date,
        });
        if (!active) return;
        if (result.error) setError(result.error);
        else if (result.intraday?.date === date && result.intraday.points.length) setSeries(result.intraday);
        else setError('该交易日暂无分钟数据');
      } catch {
        if (active) setError('历史分时查询失败，请返回日 K 后重试。');
      }
    }
    void loadDay();
    return () => {
      active = false;
    };
  }, [date, symbol]);
  function selectDay(day: string) {
    setError('');
    setSeries(null);
    setDate(day);
  }
  return { date, series, error, selectDay };
}
