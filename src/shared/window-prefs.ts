import { z } from 'zod';
import type { ViewState } from './contracts/desktop';
import { sortWatch, type Stock } from './domain/watchlist';
import { quantityOf } from './domain/portfolio/trade';

export const hotkeyNames = {
  toggle: '隐藏 / 恢复',
  mini: '切换极简',
  pin: '切换置顶',
  privacy: '持仓隐私',
  interact: '按住临时操作',
};
export type Hotkey = keyof typeof hotkeyNames;
export const hotkeys = Object.keys(hotkeyNames) as Hotkey[];
export const colorNames = { classic: '经典', soft: '柔和', mono: '单色', blue: '蓝灰' };
export const minOpacity = 20;
export const maxOpacity = 100;
export const opacityStep = 5;
const opacity = z.number().int().min(minOpacity).max(maxOpacity);
const shortcut = z.string().regex(/^(?=.+\+)(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F[1-9]|F1[0-2])$/);
const optionalKey = z.union([shortcut, z.literal('')]);
const prefsSchema = z.strictObject({
  pinned: z.boolean(),
  dock: z.boolean(),
  fade: z.boolean(),
  hover: opacity,
  idle: opacity,
  palette: z.enum(['classic', 'soft', 'mono', 'blue']),
  direction: z.enum(['vertical', 'horizontal']),
  source: z.union([z.literal('watch'), z.literal('positions'), z.string().regex(/^group:.{1,128}$/)]),
  keys: z.strictObject({
    toggle: optionalKey,
    mini: optionalKey,
    pin: optionalKey,
    privacy: optionalKey,
    interact: shortcut,
  }),
});
export type WindowPrefs = z.infer<typeof prefsSchema>;
export const defaultWindowPrefs: WindowPrefs = {
  pinned: false,
  dock: false,
  fade: false,
  hover: 100,
  idle: 65,
  palette: 'classic',
  direction: 'vertical',
  source: 'watch',
  keys: { toggle: 'Alt+Q', mini: 'Alt+W', pin: 'Alt+E', privacy: 'Alt+D', interact: 'Alt+R' },
};
export interface WindowTools {
  prefs: WindowPrefs;
  passthrough: boolean;
  conflicts: string[];
  message: string;
}
export type WindowAction =
  | { action: 'prefs'; patch: Partial<WindowPrefs>; passthrough?: boolean }
  | { action: 'opacity'; step: 1 | -1 }
  | { action: 'passthrough'; enabled: boolean }
  | { action: 'busy'; busy: boolean }
  | { action: 'menu' | 'resize' | 'mini' };
export function validatePrefs(value: unknown) {
  const parsed = prefsSchema.safeParse(value);
  if (!parsed.success) throw new Error('请检查窗口选项和快捷键格式。');
  const keys = Object.values(parsed.data.keys).filter(Boolean);
  if (new Set(keys).size !== keys.length) throw new Error('快捷键不能重复。');
  return parsed.data;
}
export function miniStocks(
  state: Pick<ViewState, 'positions' | 'stocks' | 'groups' | 'quotes' | 'sorts'>,
  source: string,
): Stock[] {
  if (source === 'positions')
    return state.positions
      .filter(book => quantityOf(book) > 0)
      .map(({ symbol, name }) => ({ symbol, name, pinned: false }));
  const group = state.groups.find(item => 'group:' + item.id === source);
  if (!group)
    return sortWatch(
      state.stocks.filter(stock => stock.pinned),
      state.quotes,
      state.sorts.watch,
    );
  const bySymbol = new Map(state.stocks.map(stock => [stock.symbol, stock]));
  return sortWatch(
    group.symbols.flatMap(symbol => bySymbol.get(symbol) ?? []),
    state.quotes,
    state.sorts.members,
  );
}
const maxVisibleRows = 14;
const maxVisibleCells = 6;
const verticalInsets = 8;
export const miniRowHeight = 29;
export const miniCellWidth = 192;
export const miniGrip = 16;
export function miniSize(count: number, horizontal: boolean) {
  const cells = Math.max(count, 1);
  return horizontal
    ? { width: Math.min(maxVisibleCells, cells) * miniCellWidth + miniGrip, height: 36 }
    : { width: 220, height: Math.min(maxVisibleRows, cells) * miniRowHeight + verticalInsets };
}
