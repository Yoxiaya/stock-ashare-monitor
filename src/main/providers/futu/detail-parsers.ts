import { chinaClock } from '../../../shared/domain';
import type { DetailSnapshotData, IntradaySeries, KlineBar, KlineSeries } from '../../../shared/domain';
import { object } from './feed';

type Raw = Record<string, unknown>;
const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const positive = (value: unknown): number | null => {
  const parsed = finite(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};
// 开高低收、市值、股本等字段文档用 0 表示缺失。
const requiredPositive = positive;
// 可为真实 0 的量字段。
const quantity = (value: unknown): number | null => {
  const parsed = finite(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
};
// 比率与估值字段文档用 0 表示无数据；负值（负市盈率、负委比）需保留。
const ratio = (value: unknown): number | null => {
  const parsed = finite(value);
  return parsed !== null && parsed !== 0 ? parsed : null;
};

const round4 = (value: number) => Math.round(value * 1e4) / 1e4;

// 解析行情快照。按 snapshot_list[].code 匹配标的，不默认取第一条。
export function parseSnapshot(data: unknown, symbol: string): DetailSnapshotData | null {
  const rawList = (data as Raw)?.snapshot_list;
  const list = Array.isArray(rawList) ? rawList : [];
  let row: Raw | undefined;
  for (const entry of list) {
    const record = object(entry);
    if (record.code === symbol) {
      row = record;
      break;
    }
  }
  if (!row) return null;
  const last = positive(row.last_price);
  const high = positive(row.high_price);
  const low = positive(row.low_price);
  const prevClose = positive(row.prev_close_price);
  const volume = quantity(row.volume);
  const turnover = quantity(row.turnover);
  const avgPrice =
    volume !== null && volume > 0 && turnover !== null && turnover > 0 ? round4(turnover / volume) : null;
  // 振幅缺失时用同一快照的有效高低价与正昨收推算，结果已是百分数。
  const amplitude =
    ratio(row.amplitude) ??
    (high !== null && low !== null && high >= low && prevClose !== null
      ? round4(((high - low) / prevClose) * 100)
      : null);
  const nDayChange = (days: number) => {
    const baseline = positive(row['close_price_' + days + 'day']);
    return last !== null && baseline !== null && baseline > 0 ? round4((last / baseline - 1) * 100) : null;
  };
  return {
    symbol,
    updateTime: positive(row.update_time) ?? 0,
    last,
    open: requiredPositive(row.open_price),
    high,
    low,
    prevClose,
    volume,
    turnover,
    avgPrice,
    turnoverRate: ratio(row.turnover_rate),
    amplitude,
    volumeRatio: ratio(row.volume_ratio),
    bidPrice: positive(row.bid_price),
    askPrice: positive(row.ask_price),
    bidAskRatio: ratio(row.bid_ask_ratio),
    pe: ratio(row.pe_ratio),
    peTtm: ratio(row.pe_ttm_ratio),
    pb: ratio(row.pb_ratio),
    dividendTtm: ratio(row.dividend_ratio_ttm),
    totalMarketVal: positive(row.total_market_val),
    circularMarketVal: positive(row.circular_market_val),
    issuedShares: positive(row.issued_shares),
    outstandingShares: positive(row.outstanding_shares),
    change5: nDayChange(5),
    change20: nDayChange(20),
    change60: nDayChange(60),
  };
}

// 解析当日分时。按毫秒时间去重升序，跳过仅有时间或价格无效的空点，保留午休断开，不补零。
export function parseIntraday(data: unknown, _symbol: string): IntradaySeries | null {
  const rawSections = (data as Raw)?.section_list;
  const sections = Array.isArray(rawSections) ? rawSections : [];
  const byTime = new Map<number, { p: number; volume?: number; turnover?: number }>();
  const precision = object(data).volume_precision;
  const scale =
    precision == null
      ? 1
      : typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 12
        ? 10 ** precision
        : NaN;
  let prevClose: number | null = null;
  for (const entry of sections) {
    const section = object(entry);
    const sectionClose = positive(section.last_close);
    const points = Array.isArray(section.point_list) ? section.point_list : [];
    if (prevClose === null && sectionClose !== null && points.length > 0) prevClose = sectionClose;
    for (const item of points) {
      const point = object(item);
      const time = positive(point.time);
      const price = positive(point.cur_price);
      if (time === null || price === null) continue;
      const volume =
        typeof point.volume === 'number' &&
        Number.isFinite(point.volume) &&
        point.volume >= 0 &&
        Number.isFinite(scale)
          ? point.volume / scale
          : undefined;
      const turnover =
        typeof point.turnover === 'number' && Number.isFinite(point.turnover) && point.turnover >= 0
          ? point.turnover
          : undefined;
      byTime.set(time, { p: price, volume, turnover });
    }
  }
  const ordered = [...byTime.entries()].sort(([a], [b]) => a - b);
  if (ordered.length < 2) return null;
  const date = chinaClock(ordered[0][0]).date;
  let shares = 0;
  let amount = 0;
  let complete = true;
  const points = ordered
    .filter(([time]) => chinaClock(time).date === date)
    .map(([t, { p, volume, turnover }]) => {
      if (volume == null || (turnover == null && volume > 0)) complete = false;
      shares += volume ?? 0;
      amount += turnover ?? 0;
      return { t, p, volume, average: complete && shares > 0 && amount > 0 ? amount / shares : undefined };
    });
  if (points.length < 2) return null;
  return { date, prevClose, points };
}

// 解析前复权日 K。仅保留日期与 OHLC 完整有效的记录，不补异常数据；当天未确认收盘时排除当天。
export function parseKline(data: unknown, today: string, todayClosed: boolean): KlineSeries | null {
  const rawList = (data as Raw)?.kline_list;
  const list = Array.isArray(rawList) ? rawList : [];
  const byDate = new Map<string, KlineBar>();
  for (const entry of list) {
    const row = object(entry);
    const date =
      (typeof row.date === 'number' || typeof row.date === 'string') && /^\d{8}$/.test(String(row.date))
        ? String(row.date)
        : '';
    const open = positive(row.open);
    const high = positive(row.high);
    const low = positive(row.low);
    const close = positive(row.close);
    const volume = quantity(row.volume);
    if (!date || open === null || high === null || low === null || close === null || volume === null)
      continue;
    if (high < low || high < open || high < close || low > open || low > close) continue;
    // 历史 K 线换手率是小数比例（0.008 = 0.8%），与快照百分数不同，这里原样保留。
    const turnoverRate = ratio(row.turnover_rate);
    byDate.set(date, { date, open, high, low, close, volume, turnoverRate });
  }
  let bars = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!todayClosed) bars = bars.filter(bar => bar.date !== today);
  if (bars.length === 0) return null;
  const last = bars[bars.length - 1];
  return { asOf: last.date.slice(0, 4) + '-' + last.date.slice(4, 6) + '-' + last.date.slice(6), bars };
}
