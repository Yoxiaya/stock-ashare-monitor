import { priceDigits } from '@/shared/domain';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Menu as AntMenu } from 'antd';
import type { MenuProps } from 'antd';
import {
  ArrowDownToLine,
  ChartLine,
  Copy,
  Maximize2,
  Minimize2,
  Plus,
  Ruler,
  Settings2,
  Trash2,
} from 'lucide-react';
import { toggleChart, horizontalLines, notify, show } from '@/renderer/store/store';
import type { ChartInstance } from '@/renderer/features/chart/hooks/useChartInstance';

import type { LucideIcon } from 'lucide-react';
import type { ContextTarget } from '@/renderer/features/chart/types';
const LINE_MATCH_EPSILON = 1e-9;
const MENU_INSET = 4;
const POINTER_GAP = 5;

function useMenuPosition(menu: ContextTarget | null) {
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!menu || !element) return;
    function placeMenu() {
      if (!element || !menu) return;
      const { width, height } = element.getBoundingClientRect();
      const left = Math.min(menu.x + POINTER_GAP, window.innerWidth - width - MENU_INSET);
      const top = Math.min(menu.y + POINTER_GAP, window.innerHeight - height - MENU_INSET);
      element.style.left = Math.max(MENU_INSET, left) + 'px';
      element.style.top = Math.max(MENU_INSET, top) + 'px';
    }
    placeMenu();
    window.addEventListener('resize', placeMenu);
    return () => window.removeEventListener('resize', placeMenu);
  }, [menu]);
  return menuRef;
}

function menuLabel(Icon: LucideIcon, text: string) {
  return (
    <span className="menu-row">
      <Icon size={13} />
      {text}
    </span>
  );
}
function getMenuItems(menu: ContextTarget, big: boolean, canMeasure: boolean): MenuProps['items'] {
  const history = menu.tradingDate
    ? [{ key: 'history', label: menuLabel(ChartLine, menu.tradingDate.slice(5) + ' 分时') }]
    : [];
  if (menu.lineKind === 'hline')
    return [...history, { key: 'delete-hline', danger: true, label: menuLabel(Trash2, '删除水平线') }];
  return [
    ...history,
    ...(canMeasure ? [{ key: 'measure', label: menuLabel(Ruler, '区间测量') }] : []),
    { key: 'hline', disabled: !menu.price, label: menuLabel(Plus, '添加/移除水平线') },
    { key: 'copy', disabled: !menu.price, label: menuLabel(Copy, '复制价格') },
    { type: 'divider' },
    { key: 'latest', label: menuLabel(ArrowDownToLine, '回到最新') },
    { key: 'reset', label: '重置视图' },
    { type: 'divider' },
    { key: 'big', label: menuLabel(big ? Minimize2 : Maximize2, big ? '退出大图' : '放大图表') },
    { key: 'settings', label: menuLabel(Settings2, '图表设置') },
  ];
}
async function copyPrice(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify('已复制价格 ' + text);
  } catch {
    notify('无法复制价格，请检查剪贴板权限。');
  }
}
function togglePriceLine(symbol: string, price: number) {
  const lines = horizontalLines.get(symbol) ?? [];
  const existing = lines.find(line => Math.abs(line.price - price) < LINE_MATCH_EPSILON);
  horizontalLines.set(
    symbol,
    existing
      ? lines.filter(line => line.id !== existing.id)
      : [...lines, { id: 'h:' + Date.now() + ':' + lines.length, price }],
  );
}
interface MenuPropsInput {
  markerMenu?: { items: MenuProps['items']; select: (key: string) => void };
  instance: ChartInstance;
  symbol: string;
  big: boolean;
  onMeasure?: () => void;
  onHistory: (day: string) => void;
}
function handleSelection({
  instance,
  symbol,
  big,
  onHistory,
  onMeasure,
}: MenuPropsInput): NonNullable<MenuProps['onClick']> {
  const { menu, controllerRef, setMenu, setHVersion } = instance;
  return ({ key, domEvent }) => {
    domEvent.stopPropagation();
    setMenu(null);
    const price = menu?.price ?? 0;
    switch (key) {
      case 'measure':
        onMeasure?.();
        break;
      case 'history':
        if (menu?.tradingDate) onHistory(menu.tradingDate);
        break;
      case 'hline':
        if (price <= 0) return;
        togglePriceLine(symbol, price);
        setHVersion(value => value + 1);
        break;
      case 'copy':
        void copyPrice(price.toFixed(priceDigits(symbol)));
        break;
      case 'latest':
        controllerRef.current?.goRealtime();
        break;
      case 'reset':
        controllerRef.current?.resetScale();
        break;
      case 'big':
        void toggleChart(big);
        break;
      case 'settings':
        show({ kind: 'chart-settings' });
        break;
      case 'delete-hline':
        horizontalLines.set(
          symbol,
          (horizontalLines.get(symbol) ?? []).filter(line => line.id !== menu?.lineId),
        );
        setHVersion(value => value + 1);
        break;
    }
  };
}
export function ChartContextMenu(props: MenuPropsInput) {
  const {
    instance: { menu, setMenu },
    big,
  } = props;
  const menuRef = useMenuPosition(menu);
  const closeMenu = () => setMenu(null);
  useEffect(() => {
    if (!menu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setMenu(null);
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [menu, setMenu]);
  if (!menu) return null;
  return (
    <>
      <div
        className="menu-mask"
        onClick={closeMenu}
        onContextMenu={event => {
          event.preventDefault();
          closeMenu();
        }}
      />
      <div ref={menuRef} className={big ? 'chart-menu' : 'chart-menu compact-menu'}>
        <AntMenu
          theme="dark"
          mode="inline"
          inlineIndent={big ? 20 : 6}
          selectable={false}
          items={props.markerMenu?.items ?? getMenuItems(menu, big, !!props.onMeasure)}
          onClick={
            props.markerMenu
              ? ({ key }) => {
                  setMenu(null);
                  props.markerMenu?.select(key);
                }
              : handleSelection(props)
          }
          style={{ border: 0, background: 'transparent' }}
        />
      </div>
    </>
  );
}
