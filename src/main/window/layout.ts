import { miniSize } from '@/shared/window-prefs';
import type { BrowserWindow, Screen } from 'electron';
import type { ViewState, WindowLayout } from '@/shared/domain';

export const compactSize = { width: 280, height: 480, minWidth: 280, minHeight: 270 };
const sizes = {
  compact: compactSize,
  mini: { ...miniSize(1, false), minWidth: 160, minHeight: 32 },
  expanded: { width: 1080, height: 700, minWidth: 690, minHeight: 420 },
  chart: { width: 960, height: 680, minWidth: 640, minHeight: 460 },
};

interface SavedWindow {
  layout: Exclude<WindowLayout, 'chart'>;
  bounds: Electron.Rectangle;
  maximized: boolean;
}

export let layout: WindowLayout = 'compact';
let compactBounds: Electron.Rectangle | undefined;
let chartReturn: SavedWindow | undefined;

function centeredBounds(reference: Electron.Rectangle, target: WindowLayout) {
  const { width, height } = sizes[target];
  return {
    width,
    height,
    x: Math.round(reference.x + (reference.width - width) / 2),
    y: Math.round(reference.y + (reference.height - height) / 2),
  };
}

function placeWindow(
  window: BrowserWindow,
  target: WindowLayout,
  bounds: Electron.Rectangle,
  area: Electron.Rectangle,
) {
  const size = sizes[target];
  const minWidth = Math.min(size.minWidth, area.width);
  const minHeight = Math.min(size.minHeight, area.height);
  const width = Math.min(Math.max(bounds.width, minWidth), area.width);
  const height = Math.min(Math.max(bounds.height, minHeight), area.height);
  // Windows 会按当前最小尺寸限制 setBounds，必须先解除上一个布局的限制。
  window.setMinimumSize(minWidth, minHeight);
  window.setBounds({
    width,
    height,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  });
}

export function setWindowLayout(
  window: BrowserWindow | undefined,
  request: WindowLayout | 'exit-chart',
  snapshot: () => ViewState,
  screen: Pick<Screen, 'getDisplayMatching'>,
) {
  if (!window || window.isDestroyed() || request === layout) return;
  if (request === 'exit-chart' && (layout !== 'chart' || !chartReturn)) return;
  const restore = layout === 'chart' ? chartReturn : undefined;
  const target = request === 'exit-chart' ? restore?.layout : request;
  if (!target || !['compact', 'expanded', 'chart', 'mini'].includes(target))
    throw new Error('无法识别窗口模式。');

  const current = window.getNormalBounds();
  const wasMaximized = window.isMaximized();
  if (layout === 'compact') compactBounds = current;
  if (target === 'chart' && layout !== 'chart') {
    chartReturn = { layout, bounds: current, maximized: wasMaximized };
  }

  const saved = restore?.layout === target ? restore : undefined;
  const previousBounds = saved?.bounds ?? (target === 'compact' ? compactBounds : undefined);
  const area = screen.getDisplayMatching(previousBounds ?? current).workArea;
  const bounds =
    previousBounds ??
    (target === 'mini'
      ? { ...current, width: sizes.mini.width, height: sizes.mini.height }
      : centeredBounds(current, target));
  if (wasMaximized) window.unmaximize();
  placeWindow(window, target, bounds, area);
  if (saved?.maximized) window.maximize();

  if (layout === 'chart') chartReturn = undefined;
  layout = target;
  window.webContents.send('monitor:update', snapshot());
}
