import type { DetailSnapshotData } from '@/shared/domain';
import { int, money, percent, plainPct, ratioText, sharesText, yuanText } from '@/renderer/format';

interface OvItem {
  label: string;
  display: string;
  title?: string;
  cls?: string;
}

// 概览分组（量价/活跃度/盘口/估值/规模/阶段表现），沿用快照解析结果与单位口径。
export function OverviewGroups({ data }: { data: DetailSnapshotData | null }) {
  if (!data) return null;
  const upDown = (value: number | null) => (value == null || value === 0 ? '' : value > 0 ? 'up' : 'down');
  const priceItem = (label: string, value: number | null): OvItem => ({
    label,
    display: value == null ? '—' : value.toFixed(2),
    title: value == null ? undefined : '¥' + money.format(value),
  });

  const group = (title: string, items: OvItem[]) => (
    <section className="ov-group" key={title}>
      <h3>{title}</h3>
      <div className="ov-grid">
        {items.map(({ label, display, title, cls }) => (
          <div className="ov-item" key={label}>
            <span>{label}</span>
            <strong className={cls} title={title}>
              {display}
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
  return [
    group('量价', [
      {
        label: '成交量',
        display: sharesText(data.volume),
        title: data.volume == null ? undefined : int.format(Math.round(data.volume)) + ' 股',
      },
      {
        label: '成交额',
        display: yuanText(data.turnover),
        title: data.turnover == null ? undefined : '¥' + money.format(data.turnover),
      },
      priceItem('成交均价', data.avgPrice),
    ]),
    group('活跃度', [
      { label: '换手率', display: plainPct(data.turnoverRate) },
      { label: '振幅', display: plainPct(data.amplitude) },
      { label: '量比', display: ratioText(data.volumeRatio) },
    ]),
    group('盘口 · 一档', [
      priceItem('买一价', data.bidPrice),
      priceItem('卖一价', data.askPrice),
      { label: '委比', display: percent(data.bidAskRatio), cls: upDown(data.bidAskRatio) },
    ]),
    group('估值', [
      { label: '市盈率（静）', display: ratioText(data.pe) },
      { label: '市盈率 TTM', display: ratioText(data.peTtm) },
      { label: '市净率', display: ratioText(data.pb) },
      { label: '股息率 TTM', display: plainPct(data.dividendTtm) },
    ]),
    group('规模', [
      {
        label: '总市值',
        display: yuanText(data.totalMarketVal),
        title: data.totalMarketVal == null ? undefined : '¥' + money.format(data.totalMarketVal),
      },
      {
        label: '流通市值',
        display: yuanText(data.circularMarketVal),
        title: data.circularMarketVal == null ? undefined : '¥' + money.format(data.circularMarketVal),
      },
      {
        label: '总股本',
        display: sharesText(data.issuedShares),
        title: data.issuedShares == null ? undefined : int.format(Math.round(data.issuedShares)) + ' 股',
      },
      {
        label: '流通股本',
        display: sharesText(data.outstandingShares),
        title:
          data.outstandingShares == null ? undefined : int.format(Math.round(data.outstandingShares)) + ' 股',
      },
    ]),
    group('阶段表现 · 按快照基准价', [
      { label: '5日涨跌幅', display: percent(data.change5), cls: upDown(data.change5) },
      { label: '20日涨跌幅', display: percent(data.change20), cls: upDown(data.change20) },
      { label: '60日涨跌幅', display: percent(data.change60), cls: upDown(data.change60) },
    ]),
  ];
}
