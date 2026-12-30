import { resolveSecurity, securityName } from '@/renderer/security-search';
import { SecurityInput } from './security-input';
import { useState } from 'react';
import { Button, Form, Input, Modal, Select } from 'antd';
import { type Command, type ViewState } from '@/shared/domain';
import { notify, run, show, type Dialog } from '@/renderer/store/store';
import ui from '@/renderer/app/shell.module.css';
import { Settings } from '@/renderer/features/settings/Settings';
import { ChartSettings } from '@/renderer/features/chart/components/ChartSettings';

type Values = { symbol: string; name: string; to: string };
const required = [{ required: true, message: '请填写此项' }];
const nameRules = [{ required: true, whitespace: true, message: '请输入分组名称' }];

export function Dialogs({ state, dialog: d }: { state: ViewState; dialog: Dialog }) {
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const targets =
    d.kind === 'move' ? state.groups.filter(g => g.id !== d.from && !g.symbols.includes(d.symbol)) : [];
  const title = dialogTitle(d);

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
        <ChartSettings prefs={state.chartPrefs} large={state.layout !== 'compact'} />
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

function dialogTitle(dialog: Dialog) {
  switch (dialog.kind) {
    case 'settings':
      return '行情与设置';
    case 'confirm':
      return dialog.title;
    case 'stock':
      return dialog.group ? '添加到「' + dialog.group.name + '」' : '添加自选';
    case 'group':
      return dialog.group ? '重命名分组' : '新建分组';
    case 'move':
      return dialog.from ? '移动到分组' : '添加到分组';
    case 'chart-settings':
      return '图表设置';
  }
}
