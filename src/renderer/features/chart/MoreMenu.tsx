import { useState } from 'react';
import { Menu as AntMenu } from 'antd';
import type { MenuProps } from 'antd';
import { ArrowDownToLine, Maximize2, Settings2 } from 'lucide-react';

import { periodLabel } from '../../../shared/kline';
import type { Adjustment, ChartPeriod } from '../../../shared/kline';

export function MoreMenu({
  period,
  options,
  onPick,
  adjustment,
  onAdjust,
  onRefresh,
  onSettings,
  onToggleBig,
}: {
  period: ChartPeriod;
  options: ChartPeriod[];
  onPick: (period: ChartPeriod) => void;
  adjustment: Adjustment | null;
  onAdjust: (value: Adjustment) => void;
  onRefresh: () => void;
  onSettings: () => void;
  onToggleBig: () => void;
}) {
  const [open, setOpen] = useState(false);
  const items: MenuProps['items'] = [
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
  return (
    <span className="dropdown-anchor">
      <button className="period-tab" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        ⋯
      </button>
      {open && (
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
                if (key === 'adj-none' || key === 'adj-forward' || key === 'adj-backward') {
                  onAdjust(key === 'adj-none' ? 'none' : key === 'adj-forward' ? 'forward' : 'backward');
                  return;
                }
                if (key === 'refresh') {
                  onRefresh();
                  return;
                }
                if (key === 'settings') {
                  onSettings();
                  return;
                }
                if (key === 'big') {
                  onToggleBig();
                  return;
                }
                onPick(key as ChartPeriod);
              }}
            />
          </div>
        </>
      )}
    </span>
  );
}
