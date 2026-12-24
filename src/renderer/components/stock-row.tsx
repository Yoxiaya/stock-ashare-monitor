import { useEffect, useRef } from 'react';
import { type MenuProps } from 'antd';
import { FolderInput, FolderPlus, Star, Trash2 } from 'lucide-react';
import { quotePermissionDenied } from '@/shared/domain';
import type { Group, Stock, ViewState } from '@/shared/domain';
import { pin, show } from '@/renderer/store/store';
import { amount } from '@/renderer/format';
import ui from '@/renderer/app/shell.module.css';

export type Props = { state: ViewState; hidden: boolean };
export const mutedStates = new Set([
  '报价未更新',
  quotePermissionDenied,
  '行情读取授权不足',
  '订阅额度不足',
  '停牌',
  '连接中断',
  '不支持此标的',
]);

export function stockMenu(state: ViewState, stock: Stock, group?: Group): MenuProps {
  const { symbol, pinned } = stock;
  return {
    items: [
      {
        key: 'add',
        label: '添加到分组',
        icon: <FolderPlus size={14} />,
        onClick: () => show({ kind: 'move', symbol, from: null }),
      },
      ...(group
        ? [
            {
              key: 'move',
              label: '移动到分组',
              icon: <FolderInput size={14} />,
              onClick: () => show({ kind: 'move', symbol, from: group.id }),
            },
          ]
        : []),
      {
        key: 'pin',
        label: pinned ? '取消首页关注' : '加入首页自选',
        icon: <Star size={14} />,
        onClick: () => pin(state, symbol),
      },
      ...(group
        ? [
            {
              key: 'remove',
              danger: true,
              label: '从本组移除',
              icon: <Trash2 size={14} />,
              onClick: () =>
                show({
                  kind: 'confirm',
                  title: '移出分组',
                  description: '从「' + group.name + '」移除 ' + (stock.name || symbol) + '？',
                  command: { type: 'group-remove-stock', id: group.id, symbol },
                }),
            },
          ]
        : []),
    ],
  };
}

export function Price({ price, muted, symbol }: { symbol: string; price?: number; muted?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(price);
  useEffect(() => {
    const old = previous.current;
    previous.current = price;
    if (
      muted ||
      old == null ||
      price == null ||
      old === price ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const flash = ref.current?.animate(
      [{ backgroundColor: price > old ? '#ff89922b' : '#69d7ad2b' }, { backgroundColor: 'transparent' }],
      430,
    );
    return () => flash?.cancel();
  }, [price, muted]);
  return (
    <span className={ui.price} ref={ref}>
      {amount(price, symbol)}
    </span>
  );
}

// 首页保留股票代码和异常状态，完整的报价来源在详情显示。
export function watchStatus(label: string) {
  switch (label) {
    case '快照':
      return '';
    case '快照未更新':
      return '报价未更新';
    case '快照 · 停牌':
      return '停牌';
    default:
      return label;
  }
}
