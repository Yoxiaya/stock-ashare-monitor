import { InputNumber, Select, Switch } from 'antd';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { Row, patchPrefs } from './SettingRow';

const PARAM_LIMITS = { macd: 120, kdj: 60 };
const RSI_PERIODS = [6, 12, 14, 24];
type SettingsProps = { prefs: ChartPrefs };
function TripleInputs({ prefs, kind }: SettingsProps & { kind: keyof typeof PARAM_LIMITS }) {
  const values = prefs.params[kind];
  return (
    <span className="param-triple">
      {([0, 1, 2] as const).map(index => (
        <InputNumber
          key={index}
          size="small"
          min={1}
          max={PARAM_LIMITS[kind]}
          value={values[index]}
          onChange={value => {
            if (value == null) return;
            const next = values.map((previous, position) => (position === index ? value : previous));
            patchPrefs({ params: { ...prefs.params, [kind]: next } });
          }}
        />
      ))}
    </span>
  );
}
function BollingerInputs({ prefs }: SettingsProps) {
  return (
    <Row label="BOLL 参数">
      <span className="param-triple">
        <InputNumber
          size="small"
          min={5}
          max={120}
          value={prefs.params.boll[0]}
          onChange={value =>
            value != null && patchPrefs({ params: { ...prefs.params, boll: [value, prefs.params.boll[1]] } })
          }
        />
        <InputNumber
          size="small"
          min={1}
          max={6}
          step={0.5}
          value={prefs.params.boll[1]}
          onChange={value =>
            value != null && patchPrefs({ params: { ...prefs.params, boll: [prefs.params.boll[0], value] } })
          }
        />
      </span>
    </Row>
  );
}
export function IndicatorSettings({ prefs }: { prefs: ChartPrefs }) {
  return (
    <>
      <Row label="MACD 参数">
        <TripleInputs prefs={prefs} kind="macd" />
      </Row>
      <Row label="KDJ 参数">
        <TripleInputs prefs={prefs} kind="kdj" />
      </Row>
      <Row label="RSI 周期">
        <Select
          size="small"
          style={{ width: 120 }}
          value={prefs.params.rsi}
          options={RSI_PERIODS.map(value => ({ value, label: value }))}
          onChange={value => patchPrefs({ params: { ...prefs.params, rsi: value as number } })}
        />
      </Row>
      <BollingerInputs prefs={prefs} />
      <Row label="量均线 MA5/10">
        <Switch
          size="small"
          checked={prefs.params.volMa}
          onChange={value => patchPrefs({ params: { ...prefs.params, volMa: value } })}
        />
      </Row>
    </>
  );
}
