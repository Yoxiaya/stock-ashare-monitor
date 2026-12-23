import { resolveSecurity, securityName } from '../security-search';
import { SecurityInput } from './security-input';
import { useState } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Modal, Select, Switch } from 'antd';
import { defaultChartPrefs } from '../../shared/chart-prefs';
import type { ChartPrefs } from '../../shared/chart-prefs';
import { type Command, type ViewState } from '../../shared/domain';
import { chartPeriods, periodLabel } from '../../shared/kline';
import type { Adjustment, ChartPeriod } from '../../shared/kline';
import { act, notify, run, show, type Dialog } from '../store/store';
import { PermissionPanel } from '../features/settings/permissions';
import ui from '../app/shell.module.css';

type Values = { symbol: string; name: string; to: string };
const required = [{ required: true, message: '请填写此项' }];
const nameRules = [{ required: true, whitespace: true, message: '请输入分组名称' }];

const MA_CHOICES = [5, 10, 20, 30, 60, 120, 250];
const SUB_CHOICES: Array<{ value: 'vol' | 'macd' | 'kdj' | 'rsi' | 'obv'; label: string }> = [
  { value: 'vol', label: '成交量' },
  { value: 'macd', label: 'MACD' },
  { value: 'kdj', label: 'KDJ' },
  { value: 'rsi', label: 'RSI' },
  { value: 'obv', label: 'OBV' },
];

function patchPrefs(patch: Partial<ChartPrefs>) {
  void act({ type: 'chart-prefs', patch: patch as unknown as Record<string, unknown> });
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="chart-setting-row">
      <span>{label}</span>
      {children}
    </div>
  );
}

function ChartSettings({ prefs }: { prefs: ChartPrefs }) {
  const [maPeriods, setMaPeriods] = useState<number[]>(prefs.maPeriods);
  const [subs, setSubs] = useState(prefs.subs.map(sub => sub.type));
  return (
    <div className="chart-settings">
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
      <Row label="均线周期">
        <Checkbox.Group
          options={MA_CHOICES.map(n => ({ label: n, value: n }))}
          value={maPeriods}
          onChange={values => {
            const next = [...values].sort((a, b) => a - b);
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
      <Row label="红涨绿跌">
        <Switch size="small" checked={prefs.redUp} onChange={value => patchPrefs({ redUp: value })} />
      </Row>
      <Row label="空心阳线">
        <Switch
          size="small"
          checked={prefs.hollowCandles}
          onChange={value => patchPrefs({ hollowCandles: value })}
        />
      </Row>
      <Row label="网格线">
        <Switch size="small" checked={prefs.grid} onChange={value => patchPrefs({ grid: value })} />
      </Row>
      <Row label="十字光标">
        <Switch size="small" checked={prefs.crosshair} onChange={value => patchPrefs({ crosshair: value })} />
      </Row>
      <Row label="最新价线">
        <Switch size="small" checked={prefs.priceLine} onChange={value => patchPrefs({ priceLine: value })} />
      </Row>
      <Row label="昨收参考线">
        <Switch
          size="small"
          checked={prefs.prevCloseLine}
          onChange={value => patchPrefs({ prevCloseLine: value })}
        />
      </Row>
      <Row label="可视区高低点">
        <Switch
          size="small"
          checked={prefs.highLowMarks}
          onChange={value => patchPrefs({ highLowMarks: value })}
        />
      </Row>
      <Row label="形成中K线">
        <Switch
          size="small"
          checked={prefs.formingBar}
          onChange={value => patchPrefs({ formingBar: value })}
        />
      </Row>
      <Row label="MACD 参数">
        <span className="param-triple">
          {([0, 1, 2] as const).map(index => (
            <InputNumber
              key={index}
              size="small"
              min={1}
              max={120}
              value={prefs.params.macd[index]}
              onChange={value =>
                value != null &&
                patchPrefs({
                  params: { ...prefs.params, macd: patchTriple(prefs.params.macd, index, value) },
                })
              }
            />
          ))}
        </span>
      </Row>
      <Row label="KDJ 参数">
        <span className="param-triple">
          {([0, 1, 2] as const).map(index => (
            <InputNumber
              key={index}
              size="small"
              min={1}
              max={60}
              value={prefs.params.kdj[index]}
              onChange={value =>
                value != null &&
                patchPrefs({ params: { ...prefs.params, kdj: patchTriple(prefs.params.kdj, index, value) } })
              }
            />
          ))}
        </span>
      </Row>
      <Row label="RSI 周期">
        <Select
          size="small"
          style={{ width: 120 }}
          value={prefs.params.rsi}
          options={[6, 12, 14, 24].map(value => ({ value, label: value }))}
          onChange={value => patchPrefs({ params: { ...prefs.params, rsi: value as number } })}
        />
      </Row>
      <Row label="BOLL 参数">
        <span className="param-triple">
          <InputNumber
            size="small"
            min={5}
            max={120}
            value={prefs.params.boll[0]}
            onChange={value =>
              value != null &&
              patchPrefs({ params: { ...prefs.params, boll: [value, prefs.params.boll[1]] } })
            }
          />
          <InputNumber
            size="small"
            min={1}
            max={6}
            step={0.5}
            value={prefs.params.boll[1]}
            onChange={value =>
              value != null &&
              patchPrefs({ params: { ...prefs.params, boll: [prefs.params.boll[0], value] } })
            }
          />
        </span>
      </Row>
      <Row label="量均线 MA5/10">
        <Switch
          size="small"
          checked={prefs.params.volMa}
          onChange={value => patchPrefs({ params: { ...prefs.params, volMa: value } })}
        />
      </Row>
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

function patchTriple<T>(source: [T, T, T], index: number, value: T): [T, T, T] {
  const next: [T, T, T] = [source[0], source[1], source[2]];
  next[index] = value;
  return next;
}

function Settings({ state }: { state: ViewState }) {
  const send = (command: Command, notice?: string) => {
    show(null);
    void act(command, notice);
  };
  const demo = state.mode === 'demo';
  const [diagnosing, setDiagnosing] = useState(false);
  if (diagnosing) return <PermissionPanel state={state} back={() => setDiagnosing(false)} />;
  return (
    <div className={ui.settings}>
      <p>{state.connection.message}</p>
      {state.authorizationMessage && state.authorizationMessage !== state.connection.message && (
        <p>{state.authorizationMessage}</p>
      )}
      <div>
        富途云端
        <Button
          disabled={state.connection.phase === 'authorizing'}
          onClick={() => send({ type: 'authorize' })}
        >
          {state.authorized ? '重新授权' : '浏览器授权'}
        </Button>
      </div>
      {state.authorized && (
        <div>
          实盘连接
          <Button onClick={() => send(demo ? { type: 'mode', mode: 'live' } : { type: 'reconnect' })}>
            {demo ? '切到实时行情' : '重新连接'}
          </Button>
        </div>
      )}
      <div>
        行情权限诊断
        <Button id="quote-diagnostics" onClick={() => setDiagnosing(true)}>
          查看
        </Button>
      </div>
      <div>
        模拟行情
        <Button disabled={demo} onClick={() => send({ type: 'mode', mode: 'demo' })}>
          {demo ? '正在使用' : '切到模拟行情'}
        </Button>
      </div>
      <div>
        开始菜单
        <Button onClick={() => send({ type: 'notification-shortcut' }, '已注册快捷方式')}>
          注册快捷方式
        </Button>
      </div>
    </div>
  );
}

export function Dialogs({ state, dialog: d }: { state: ViewState; dialog: Dialog }) {
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const targets =
    d.kind === 'move' ? state.groups.filter(g => g.id !== d.from && !g.symbols.includes(d.symbol)) : [];
  const title =
    d.kind === 'settings'
      ? '行情与设置'
      : d.kind === 'confirm'
        ? d.title
        : d.kind === 'stock'
          ? d.group
            ? '添加到「' + d.group.name + '」'
            : '添加自选'
          : d.kind === 'group'
            ? d.group
              ? '重命名分组'
              : '新建分组'
            : d.kind === 'move'
              ? d.from
                ? '移动到分组'
                : '添加到分组'
              : '图表设置';

  async function submit(v: Values) {
    if (busy) return;
    let cmd: Command;
    switch (d.kind) {
      case 'settings':
        return;
      case 'confirm':
        cmd = d.command;
        break;
      case 'move':
        cmd = { type: 'group-move', from: d.from, to: v.to, before: null, symbol: d.symbol };
        break;
      case 'group':
        cmd = d.group
          ? { type: 'group-rename', id: d.group.id, name: v.name.trim() }
          : { type: 'group-add', name: v.name.trim() };
        break;
      case 'stock': {
        const symbol = resolveSecurity(v.symbol);
        const data = { symbol, name: v.name?.trim() || securityName(symbol) };
        cmd = d.group ? { type: 'group-add-stock', id: d.group.id, ...data } : { type: 'add', ...data };
        break;
      }
      default:
        return;
    }
    setBusy(true);
    const failure = await run(cmd);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    show(null);
    notify(d.kind === 'confirm' ? '操作完成' : '已保存');
  }

  return (
    <Modal
      open
      centered
      width={346}
      title={title}
      footer={null}
      maskClosable={!busy}
      closable={!busy}
      onCancel={() => !busy && show(null)}
      keyboard={!busy}
      className={ui.dialog}
    >
      {d.kind === 'settings' ? (
        <Settings state={state} />
      ) : d.kind === 'chart-settings' ? (
        <ChartSettings prefs={state.chartPrefs} />
      ) : (
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={submit}
          initialValues={{
            symbol: d.kind === 'stock' ? d.symbol : undefined,
            name: d.kind === 'group' ? d.group?.name : '',
            to: targets[0]?.id,
          }}
        >
          {d.kind === 'confirm' && <p>{d.description}</p>}
          {d.kind === 'stock' && (
            <>
              <Form.Item
                label="股票 / ETF"
                name="symbol"
                validateTrigger="onBlur"
                rules={[
                  {
                    validator: async (_, value) => {
                      resolveSecurity(value || '');
                    },
                  },
                ]}
              >
                <SecurityInput stocks={state.stocks} />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(prev, next) => prev.symbol !== next.symbol}>
                {({ getFieldValue }) => {
                  const value = getFieldValue('symbol') as string | undefined;
                  if (!value) return null;
                  try {
                    return <small>{securityName(resolveSecurity(value))}</small>;
                  } catch {
                    return null;
                  }
                }}
              </Form.Item>
              <Form.Item label="显示名称（选填）" name="name">
                <Input placeholder="留空使用默认名称" maxLength={40} />
              </Form.Item>
            </>
          )}
          {d.kind === 'group' && (
            <Form.Item label="分组名称" name="name" rules={nameRules}>
              <Input autoFocus maxLength={24} placeholder="例如 新能源" />
            </Form.Item>
          )}
          {d.kind === 'move' &&
            (targets.length ? (
              <Form.Item name="to" label="目标分组" rules={required}>
                <Select options={targets.map(g => ({ value: g.id, label: g.name }))} />
              </Form.Item>
            ) : (
              <p>没有可选分组，请先新增分组。</p>
            ))}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className={ui.actions}>
            <Button disabled={busy} onClick={() => show(null)}>
              取消
            </Button>
            <Button
              danger={d.kind === 'confirm'}
              disabled={d.kind === 'move' && !targets.length}
              loading={busy}
              type="primary"
              htmlType="submit"
            >
              {d.kind === 'confirm' ? '确认' : d.kind === 'stock' ? '添加' : '保存'}
            </Button>
          </div>
        </Form>
      )}
    </Modal>
  );
}
