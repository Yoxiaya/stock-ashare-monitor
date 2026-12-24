import { useState } from 'react';
import { Menu as AntMenu } from 'antd';
import type { MenuProps } from 'antd';
import { ArrowDownToLine, Maximize2, Settings2 } from 'lucide-react';
import { periodLabel } from '@/shared/kline';
import type { Adjustment, ChartPeriod } from '@/shared/kline';

interface MoreMenuProps {
  period: ChartPeriod;
  options: ChartPeriod[];
  onPick: (period: ChartPeriod) => void;
  adjustment: Adjustment | null;
  onAdjust: (value: Adjustment) => void;
  onRefresh: () => void;
  onSettings: () => void;
  onToggleBig: () => void;
}
function buildItems({ options, period, adjustment }: MoreMenuProps): MenuProps['items'] {
  return [
    ...options.map(key => ({
      key,
      label: periodLabel[key] + (period === key ? ' ✓' : ''),
    })),
    ...(adjustment != null
      ? [
          { type: 'divider' as const },
          { key: 'adj-none', label: (adjustment === 'none' ? '● ' : '') + '不复权' },
          { key: 'adj-forward', label: (adjustment === 'forward' ? '● ' : '') + '前复权' },
          { key: 'adj-backward', label: (adjustment === 'backward' ? '● ' : '') + '后复权' },
        ]
      : []),
    { type: 'divider' as const },
    {
      key: 'refresh',
      label: (
        <span className="menu-row">
          <ArrowDownToLine size={12} />
          刷新当前周期
        </span>
      ),
    },
    {
      key: 'settings',
      label: (
        <span className="menu-row">
          <Settings2 size={12} />
          图表设置
        </span>
      ),
    },
    {
      key: 'big',
      label: (
        <span className="menu-row">
          <Maximize2 size={12} />
          放大图表
        </span>
      ),
    },
  ];
}
function selectItem(key: string, props: MoreMenuProps) {
  if (key === 'adj-none') return props.onAdjust('none');
  if (key === 'adj-forward') return props.onAdjust('forward');
  if (key === 'adj-backward') return props.onAdjust('backward');
  if (key === 'refresh') return props.onRefresh();
  if (key === 'settings') return props.onSettings();
  if (key === 'big') return props.onToggleBig();
  const period = props.options.find(option => option === key);
  if (period) props.onPick(period);
}
export function MoreMenu(props: MoreMenuProps) {
  const [isOpen, setOpen] = useState(false);
  const items = buildItems(props);
  return (
    <span className="dropdown-anchor">
      <button className="period-tab" aria-expanded={isOpen} onClick={() => setOpen(value => !value)}>
        ⋯
      </button>
      {isOpen && (
        <>
          <div className="menu-mask" onClick={() => setOpen(false)} />
          <div
            className="chart-menu"
            style={{ right: 6, top: 32, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto' }}
          >
            <AntMenu
              theme="dark"
              mode="inline"
              selectable={false}
              items={items}
              style={{ border: 0, background: 'transparent' }}
              onClick={({ key, domEvent }) => {
                domEvent.stopPropagation();
                setOpen(false);
                selectItem(key, props);
              }}
            />
          </div>
        </>
      )}
    </span>
  );
}
