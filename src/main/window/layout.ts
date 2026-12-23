import { BrowserWindow, screen } from 'electron';

import type { ViewState, WindowLayout } from '../../shared/domain';

export const compactSize = { width: 280, height: 480, minWidth: 280, minHeight: 270 };
export let layout: WindowLayout = 'compact';
let compactBounds: Electron.Rectangle | undefined;
let expandedBounds: Electron.Rectangle | undefined;
let chartReturn: { layout: 'compact' | 'expanded'; maximized: boolean; bounds?: Electron.Rectangle } | null =
  null;
function clampBounds(bounds: Electron.Rectangle): Electron.Rectangle {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  };
}

function placeWindow(
  window: BrowserWindow,
  width: number,
  height: number,
  minWidth: number,
  minHeight: number,
  reference: Electron.Rectangle,
) {
  const area = screen.getDisplayMatching(reference).workArea;
  const finalWidth = Math.min(width, area.width);
  const finalHeight = Math.min(height, area.height);
  window.setMinimumSize(Math.min(finalWidth, minWidth), Math.min(finalHeight, minHeight));
  window.setBounds({
    width: finalWidth,
    height: finalHeight,
    x: Math.max(
      area.x,
      Math.min(
        Math.round(reference.x + (reference.width - finalWidth) / 2),
        area.x + area.width - finalWidth,
      ),
    ),
    y: Math.max(
      area.y,
      Math.min(
        Math.round(reference.y + (reference.height - finalHeight) / 2),
        area.y + area.height - finalHeight,
      ),
    ),
  });
}

export function setWindowLayout(
  window: BrowserWindow | undefined,
  next: WindowLayout,
  snapshot: () => ViewState,
) {
  if (!window || next === layout) return;
  if (!['compact', 'expanded', 'chart'].includes(next)) throw new Error('无法识别窗口模式。');
  const wasMaximized = window.isMaximized();
  if (wasMaximized) window.unmaximize();
  if (next === 'chart') {
    // 进入大图：记住来源布局、窗口坐标与最大化状态，退出时完整还原。
    const source = layout === 'chart' ? (chartReturn?.layout ?? 'compact') : layout;
    if (layout !== 'chart') {
      chartReturn = {
        layout: source === 'expanded' ? 'expanded' : 'compact',
        maximized: wasMaximized,
        bounds:
          source === 'compact'
            ? (compactBounds ?? window.getNormalBounds())
            : (expandedBounds ?? window.getNormalBounds()),
      };
    }
    placeWindow(window, 960, 680, 640, 460, chartReturn?.bounds ?? window.getNormalBounds());
  } else if (layout === 'chart') {
    // 从大图返回：还原来源布局；小窗优先还原精确位置，放大模式还原尺寸并按需最大化。
    const restore = chartReturn;
    chartReturn = null;
    if (restore?.layout === 'expanded') {
      placeWindow(window, 1080, 700, 690, 420, restore.bounds ?? window.getNormalBounds());
      if (restore.maximized) window.maximize();
    } else {
      window.setMinimumSize(compactSize.minWidth, compactSize.minHeight);
      const reference = restore?.bounds ?? compactBounds ?? window.getNormalBounds();
      window.setBounds(
        clampBounds({
          width: Math.max(reference.width, compactSize.minWidth),
          height: Math.max(reference.height, compactSize.minHeight),
          x: reference.x,
          y: reference.y,
        }),
      );
    }
  } else {
    const current = window.getNormalBounds();
    if (next === 'expanded') {
      compactBounds = current;
      expandedBounds = current;
      placeWindow(window, 1080, 700, 690, 420, current);
    } else {
      const reference = compactBounds ?? current;
      window.setMinimumSize(compactSize.minWidth, compactSize.minHeight);
      window.setBounds(
        clampBounds({
          width: Math.max(reference.width, compactSize.minWidth),
          height: Math.max(reference.height, compactSize.minHeight),
          x: reference.x,
          y: reference.y,
        }),
      );
    }
  }
  layout = next;
  window.webContents.send('monitor:update', snapshot());
}
