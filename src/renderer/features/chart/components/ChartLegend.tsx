import { latestPriceColor, palette } from '@/renderer/features/chart/core/theme';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { priceDigits } from '@/shared/domain';
import type { ChartPeriod } from '@/shared/kline';
import { holdingPrice, percent, sharesText, signedAmount } from '@/renderer/format';
import type { ChartReadout } from '@/renderer/features/chart/utils/readout';

import { timeText } from '@/renderer/features/chart/utils/time';
interface ReadoutProps {
  data: ChartReadout;
  period: ChartPeriod;
  symbol: string;
}
interface ReferenceLines {
  cost: number | null;
  returnPct: number | null;
  prefs: ChartPrefs;
  latest: number | null;
  reference: number | null;
  digits: number;
}

function referenceLabels({ prefs, latest, reference, digits }: ReferenceLines) {
  const showLatest = prefs.priceLine && latest != null && latest > 0;
  const showPrevious = prefs.prevCloseLine && reference != null && reference > 0;
  if (!showLatest && !showPrevious) return null;
  return (
    <>
      {showLatest && (
        <span title={'最新价 ' + latest.toFixed(digits)}>
          <i className="chart-line-key" style={{ color: latestPriceColor(latest, reference, prefs.redUp) }} />
          最新
        </span>
      )}
      {showPrevious && (
        <span title={'昨收价 ' + reference.toFixed(digits)}>
          <i className="chart-line-key" style={{ color: palette.hline, borderTopStyle: 'dashed' }} />
          昨收
        </span>
      )}
    </>
  );
}

function CostLegend({ cost, returnPct, prefs }: ReferenceLines) {
  if (cost == null) return null;
  const color = !returnPct ? palette.muted : returnPct > 0 === prefs.redUp ? palette.up : palette.down;
  return (
    <span className="chart-cost" style={{ color: palette.cost }} title="当前持仓成本 · 收益率按当前报价计算">
      当前成本 {holdingPrice(cost)} {returnPct != null && <span style={{ color }}>{percent(returnPct)}</span>}
    </span>
  );
}
export function ChartLegend({ items, lines }: { items: ChartReadout['legendSub']; lines?: ReferenceLines }) {
  const labels = lines && referenceLabels(lines);
  if (!items.length && !labels && lines?.cost == null) return null;
  return (
    <div className="chart-legend">
      {lines && <CostLegend {...lines} />}
      {lines?.cost == null && labels}
      {items.map(item => (
        <span key={item.label} style={{ color: item.color }}>
          {item.label} {item.value}
        </span>
      ))}
      {lines?.cost != null && labels}
    </div>
  );
}
export function BarLegend({ data, period, symbol }: ReadoutProps) {
  const { currentBar, currentChange, changeColor } = data;
  const digits = priceDigits(symbol);
  return (
    <div className="chart-legend">
      {currentBar ? (
        <>
          <span className="legend-time">{timeText(period, currentBar)}</span>
          <span>
            开 <b>{currentBar.open.toFixed(digits)}</b>
          </span>
          <span>
            高 <b>{currentBar.high.toFixed(digits)}</b>
          </span>
          <span>
            低 <b>{currentBar.low.toFixed(digits)}</b>
          </span>
          <span>
            收 <b style={{ color: changeColor }}>{currentBar.close.toFixed(digits)}</b>
          </span>
          {currentChange && (
            <span className={currentChange.delta < 0 ? 'down' : 'up'}>
              {signedAmount(currentChange.delta, symbol)} {percent(currentChange.pct)}
            </span>
          )}
          <span>
            量 <b>{sharesText(currentBar.volume)}</b>
          </span>
        </>
      ) : (
        <span>—</span>
      )}
    </div>
  );
}
