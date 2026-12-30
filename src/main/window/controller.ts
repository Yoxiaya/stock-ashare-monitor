import { chinaClock } from '@/shared/domain';
import { screen, type BrowserWindow } from 'electron';
import type { ViewState, WindowLayout } from '@/shared/domain';
import {
  defaultWindowPrefs,
  validatePrefs,
  miniStocks,
  miniSize,
  maxOpacity,
  minOpacity,
  opacityStep,
  type WindowAction,
  type WindowPrefs,
  type WindowTools,
  type Hotkey,
} from '@/shared/window-prefs';
import { readSetting, writeSetting } from '@/main/database/settings';
import { layout, setWindowLayout } from './layout';
import { clampBounds } from './edge';
import { WindowEffects } from './effects';
import { WindowShortcuts } from './shortcuts';
import { showMiniMenu } from './mini-menu';

const prefsKey = 'window-prefs';
function loadTools(): WindowTools {
  const initial = { passthrough: false, conflicts: [], message: '' };
  try {
    return { ...initial, prefs: validatePrefs(readSetting(prefsKey, defaultWindowPrefs)) };
  } catch {
    return { ...initial, prefs: defaultWindowPrefs, message: '窗口设置读取失败，已使用默认值。' };
  }
}
interface Context {
  snapshot: () => ViewState;
  publish: () => void;
  privacy: () => void;
  stopViewing: () => void;
}

export class WindowController {
  private tools = loadTools();
  private win?: BrowserWindow;
  private effects?: WindowEffects;
  private readonly shortcuts = new WindowShortcuts(key => this.safely(() => this.invoke(key)));
  private busy = false;
  private menuOpen = false;
  constructor(private readonly context: Context) {}
  get view() {
    return this.tools;
  }
  start(win: BrowserWindow) {
    this.win = win;
    this.effects = new WindowEffects(win, () => this.tools);
    win.webContents.on('did-start-loading', this.reload);
    const conflicts = this.shortcuts.bind(this.tools.prefs.keys, false);
    this.tools = { ...this.tools, conflicts };
    this.effects.sync();
  }
  stop() {
    this.win?.webContents.off('did-start-loading', this.reload);
    this.effects?.stop();
    this.shortcuts.stop();
  }
  private safely(action: () => void) {
    try {
      action();
    } catch (error) {
      this.tools = {
        ...this.tools,
        message: error instanceof Error ? error.message : '窗口操作失败，请从托盘恢复。',
      };
      this.context.publish();
    }
  }
  private reload = () => {
    this.busy = false;
    this.effects?.setBusy(false);
    this.recover();
  };
  recover() {
    this.effects?.reset();
    if (!this.tools.passthrough) return;
    const conflicts = this.shortcuts.bind(this.tools.prefs.keys, false);
    this.tools = { ...this.tools, passthrough: false, conflicts };
    this.effects?.sync();
    this.context.publish();
  }
  private invoke(key: Hotkey) {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    switch (key) {
      case 'toggle':
        if (win.isVisible() && !win.isMinimized()) return win.hide();
        this.effects?.reveal();
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        return;
      case 'mini':
        return this.handle({ action: 'mini' });
      case 'interact':
        if (win.isVisible()) this.effects?.hold();
        return;
      case 'privacy':
        return this.context.privacy();
      case 'pin':
        return this.handle({ action: 'prefs', patch: { pinned: !this.tools.prefs.pinned } });
    }
  }
  private configure(prefs: WindowPrefs, passthrough: boolean) {
    const old = this.tools;
    const rebind =
      old.passthrough !== passthrough || JSON.stringify(old.prefs.keys) !== JSON.stringify(prefs.keys);
    const conflicts = rebind ? this.shortcuts.bind(prefs.keys, passthrough) : old.conflicts;
    try {
      if (rebind && conflicts.some(key => key === prefs.keys.interact || !old.conflicts.includes(key)))
        throw new Error('快捷键已被占用：' + conflicts.join('、'));
      if (prefs !== old.prefs) writeSetting(prefsKey, prefs);
    } catch (error) {
      if (rebind) this.tools = { ...old, conflicts: this.shortcuts.bind(old.prefs.keys, old.passthrough) };
      throw new Error(conflicts.length ? '快捷键不可用：' + conflicts.join('、') : '窗口设置保存失败。', {
        cause: error,
      });
    }
    this.tools = { prefs, passthrough, conflicts, message: '' };
    if (old.prefs.source !== prefs.source || old.prefs.direction !== prefs.direction) this.resizeMini();
    this.effects?.sync();
    this.context.publish();
  }
  switchLayout(request: WindowLayout | 'exit-chart') {
    const previous = layout;
    this.effects?.reset();
    if (request !== 'mini' && request !== 'compact' && this.tools.passthrough)
      this.configure(this.tools.prefs, false);
    setWindowLayout(this.win, request, this.context.snapshot, screen);
    if (previous !== layout) this.context.stopViewing();
    this.resizeMini();
    this.effects?.sync();
  }
  private resizeMini() {
    const win = this.win;
    if (layout !== 'mini' || !win || win.isDestroyed()) return;
    const { source, direction } = this.tools.prefs;
    const state = this.context.snapshot();
    const count = miniStocks(state, source).length;
    const horizontal = direction === 'horizontal';
    const hasTotal = horizontal && !state.hidePositions && !!state.profits[chinaClock(Date.now()).date];
    const size = miniSize(count + (hasTotal && count ? 1 : 0), horizontal);
    const bounds = win.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const right = area.x + area.width;
    const x = bounds.x + bounds.width === right ? right - size.width : bounds.x;
    this.effects?.reveal();
    win.setBounds(clampBounds({ ...bounds, ...size, x }, area));
  }
  private menu() {
    if (!this.win || layout !== 'mini') return;
    this.menuOpen = true;
    this.effects?.setBusy(true);
    showMiniMenu(
      this.win,
      this.tools,
      this.context.snapshot().groups,
      action => this.safely(() => this.handle(action)),
      () => {
        this.menuOpen = false;
        this.effects?.setBusy(this.busy);
      },
    );
  }
  handle(input: WindowAction) {
    const { prefs, passthrough } = this.tools;
    switch (input.action) {
      case 'busy':
        if (typeof input.busy !== 'boolean') break;
        this.busy = input.busy;
        this.effects?.setBusy(this.busy || this.menuOpen);
        return;
      case 'resize':
        return this.resizeMini();
      case 'menu':
        return this.menu();
      case 'mini':
        if (layout === 'chart' || this.busy) throw new Error('请先结束编辑、关闭弹窗或退出大图。');
        return this.switchLayout(layout === 'mini' ? 'compact' : 'mini');
      case 'passthrough':
        if (
          typeof input.enabled !== 'boolean' ||
          (input.enabled && layout !== 'compact' && layout !== 'mini')
        )
          break;
        return this.configure(prefs, input.enabled);
      case 'prefs':
        if (!input.patch || typeof input.patch !== 'object' || Array.isArray(input.patch)) break;
        if (
          input.passthrough !== undefined &&
          (typeof input.passthrough !== 'boolean' || (input.passthrough && layout !== 'compact'))
        )
          break;
        return this.configure(validatePrefs({ ...prefs, ...input.patch }), input.passthrough ?? passthrough);
      case 'opacity': {
        if (layout !== 'compact') return;
        if (input.step !== 1 && input.step !== -1) break;
        const hover = Math.max(minOpacity, Math.min(maxOpacity, prefs.hover + input.step * opacityStep));
        return this.configure({ ...prefs, fade: true, hover }, passthrough);
      }
    }
    throw new Error('当前窗口不支持此操作。');
  }
}
