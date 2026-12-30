import { useState } from 'react';
import { Button, Checkbox, Select, Switch } from 'antd';
import { defaultChartPrefs } from '@/shared/chart-prefs';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { chartPeriods, periodLabel } from '@/shared/kline';
import type { Adjustment, ChartPeriod } from '@/shared/kline';
import { IndicatorSettings } from './IndicatorSettings';
import { Row, patchPrefs } from './SettingRow';
const MA_CHOICES = [5, 10, 20, 30, 60, 120, 250];
const SUB_CHOICES: Array<{ value: 'vol' | 'macd' | 'kdj' | 'rsi' | 'obv'; label: string }> = [
  { value: 'vol', label: '成交量' },
  { value: 'macd', label: 'MACD' },
  { value: 'kdj', label: 'KDJ' },
  { value: 'rsi', label: 'RSI' },
  { value: 'obv', label: 'OBV' },
];

type SettingsProps = { prefs: ChartPrefs };
const DISPLAY_OPTIONS = [
  ['redUp', '红涨绿跌'],
  ['hollowCandles', '空心阳线'],
  ['grid', '网格线'],
  ['crosshair', '十字光标'],
  ['priceLine', '最新价线'],
  ['prevCloseLine', '昨收参考线'],
  ['costLine', '持仓成本线'],
  ['tradeMarkers', '交易买卖标记'],
  ['highLowMarks', '可视区高低点'],
  ['formingBar', '形成中K线'],
] as const;
function ChartDefaults({ prefs }: SettingsProps) {
  return (
    <>
      <Row label="默认周期">
        <Select
          size="small"
          style={{ width: 120 }}
          value={prefs.period}
          options={chartPeriods.map(key => ({ value: key, label: periodLabel[key as ChartPeriod] ?? key }))}
          onChange={value => patchPrefs({ period: value })}
        />
      </Row>
      <Row label="日线及以上复权">
        <Select
          size="small"
          style={{ width: 120 }}
          value={prefs.adjustment}
          options={[
            { value: 'none', label: '不复权' },
            { value: 'forward', label: '前复权' },
            { value: 'backward', label: '后复权' },
          ]}
          onChange={value => patchPrefs({ adjustment: value as Adjustment })}
        />
      </Row>
      <Row label="主图指标">
        <Select
          size="small"
          style={{ width: 120 }}
          value={prefs.mainIndicator}
          options={[
            { value: 'ma', label: 'MA' },
            { value: 'ema', label: 'EMA' },
            { value: 'boll', label: 'BOLL' },
            { value: 'off', label: '不显示' },
          ]}
          onChange={value => patchPrefs({ mainIndicator: value })}
        />
      </Row>
    </>
  );
}
function IndicatorChoices({ prefs }: SettingsProps) {
  const [maPeriods, setMaPeriods] = useState<number[]>(prefs.maPeriods);
  const [subs, setSubs] = useState(prefs.subs.map(sub => sub.type));
  return (
    <>
      <Row label="均线周期">
        <Checkbox.Group
          options={MA_CHOICES.map(n => ({ label: n, value: n }))}
          value={maPeriods}
          onChange={values => {
            const next = values.toSorted((a, b) => a - b);
            setMaPeriods(next);
            patchPrefs({ maPeriods: next });
          }}
        />
      </Row>
      <Row label="副图（最多 3 个）">
        <Checkbox.Group
          options={SUB_CHOICES}
          value={subs}
          onChange={values => {
            const next = SUB_CHOICES.map(item => item.value).filter(kind => values.includes(kind));
            setSubs(next);
            patchPrefs({ subs: next.map(type => ({ type })) });
          }}
        />
      </Row>
    </>
  );
}
export function ChartSettings({ prefs, large }: SettingsProps & { large: boolean }) {
  return (
    <div className="chart-settings">
      <ChartDefaults prefs={prefs} />
      <IndicatorChoices prefs={prefs} />
      {large && prefs.costLine && (
        <Row label="成本线模式">
          <Select
            size="small"
            style={{ width: 145 }}
            value={prefs.historicalCost ? 'history' : 'current'}
            options={[
              { value: 'current', label: '当前成本' },
              { value: 'history', label: '历史动态成本' },
            ]}
            onChange={value => patchPrefs({ historicalCost: value === 'history' })}
          />
        </Row>
      )}
      {large && prefs.costLine && prefs.historicalCost && <small>有交易记录时临时显示不复权行情。</small>}
      {DISPLAY_OPTIONS.map(([key, label]) => (
        <Row key={key} label={label}>
          <Switch size="small" checked={prefs[key]} onChange={value => patchPrefs({ [key]: value })} />
        </Row>
      ))}
      <IndicatorSettings prefs={prefs} />
      <div className="chart-setting-row">
        <span />
        <Button size="small" onClick={() => patchPrefs(defaultChartPrefs)}>
          恢复默认
        </Button>
      </div>
      <div className="chart-credit">
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
          TradingView Lightweight Charts™
        </a>
        <br />
        Copyright (c) 2026 TradingView, Inc.
      </div>
    </div>
  );
}
