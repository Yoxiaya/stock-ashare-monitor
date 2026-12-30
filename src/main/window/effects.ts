import { screen, type BrowserWindow, type Input } from 'electron';
import type { WindowTools } from '@/shared/window-prefs';
import { layout } from './layout';
import { clampBounds, contains, EdgeTimer, snapEdge, strip } from './edge';

const pollMs = 100;
const settleMs = 180;
const recoveryMs = 30000;
export class WindowEffects {
  private readonly timer = new EdgeTimer();
  private busy = false;
  private held = false;
  private ignoring = false;
  private opacity = 1;
  private interval?: ReturnType<typeof setInterval>;
  private moveTimer?: ReturnType<typeof setTimeout>;
  private fallback?: ReturnType<typeof setTimeout>;
  constructor(
    private readonly win: BrowserWindow,
    private readonly read: () => WindowTools,
  ) {
    win.on('move', this.moving);
    win.on('moved', this.snap);
    win.on('hide', this.reset);
    win.on('blur', this.release);
    win.webContents.on('before-input-event', this.key);
    screen.on('display-removed', this.relocate);
    screen.on('display-metrics-changed', this.relocate);
  }
  private get small() {
    return layout === 'mini' || layout === 'compact';
  }
  private relocate = () => {
    if (this.win.isDestroyed() || this.win.isMaximized()) return;
    this.reveal();
    const bounds = this.win.getBounds();
    this.win.setBounds(clampBounds(bounds, screen.getDisplayMatching(bounds).workArea));
  };
  private moving = () => {
    if (!this.read().prefs.dock) return;
    this.reveal();
    clearTimeout(this.moveTimer);
    this.moveTimer = setTimeout(this.snap, settleMs);
  };
  snap = () => {
    if (this.win.isDestroyed()) return;
    if (!this.small || !this.read().prefs.dock || this.win.isMaximized()) return;
    const bounds = this.win.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const edge = snapEdge(bounds, area);
    if (!edge) return;
    const x = edge === 'left' ? area.x : area.x + area.width - bounds.width;
    if (x !== bounds.x) this.win.setPosition(x, bounds.y);
  };
  private tick = () => {
    const win = this.win;
    if (win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
    const { prefs } = this.read();
    if (!this.small || this.busy || this.held || win.isMaximized()) return this.reveal();
    if (!prefs.fade && !prefs.dock) return;
    const bounds = win.getBounds();
    const cursor = screen.getCursorScreenPoint();
    const edge = prefs.dock ? snapEdge(bounds, screen.getDisplayMatching(bounds).workArea) : null;
    if (!edge) this.reveal();
    else {
      const previous = this.timer.collapsed;
      this.timer.update(bounds, edge, cursor, Date.now());
      // 只保留窗口边缘的可点击区域，不把窗口挪进相邻显示器。
      if (previous !== this.timer.collapsed) win.setShape(this.timer.collapsed ? [strip(bounds, edge)] : []);
    }
    const opacity = contains(bounds, cursor) ? prefs.hover : prefs.idle;
    this.setOpacity(prefs.fade ? opacity / 100 : 1);
  };
  private setOpacity(value: number) {
    if (this.opacity === value) return;
    this.win.setOpacity(value);
    this.opacity = value;
  }
  reveal() {
    if (this.timer.collapsed) this.win.setShape([]);
    this.timer.reset();
  }
  setBusy(active: boolean) {
    this.busy = active;
    this.sync();
  }
  sync() {
    if (this.win.isDestroyed()) return;
    this.reveal();
    const { prefs, passthrough } = this.read();
    clearInterval(this.interval);
    if (this.small && (prefs.dock || prefs.fade)) this.interval = setInterval(this.tick, pollMs);
    if (this.win.isAlwaysOnTop() !== prefs.pinned) this.win.setAlwaysOnTop(prefs.pinned);
    const ignore = this.small && passthrough && !this.busy && !this.held;
    if (this.ignoring !== ignore) {
      this.win.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined);
      this.ignoring = ignore;
    }
    this.setOpacity(1);
    this.snap();
    this.tick();
  }
  hold() {
    if (this.held || !this.read().passthrough) return;
    this.held = true;
    this.sync();
    this.win.focus();
    // 若系统吞掉抬键消息，失焦或超时仍会恢复穿透。
    this.fallback = setTimeout(this.release, recoveryMs);
  }
  private key = (_event: Electron.Event, input: Input) => {
    if (!this.held || input.type !== 'keyUp') return;
    const parts = this.read().prefs.keys.interact.split('+');
    if (
      parts.includes(input.key.toUpperCase()) ||
      parts.includes(input.key === 'Control' ? 'Ctrl' : input.key)
    )
      this.release();
  };
  private release = () => {
    if (!this.held) return;
    clearTimeout(this.fallback);
    this.held = false;
    this.sync();
  };
  reset = () => {
    this.release();
    this.reveal();
  };
  stop() {
    clearInterval(this.interval);
    clearTimeout(this.fallback);
    screen.off('display-removed', this.relocate);
    screen.off('display-metrics-changed', this.relocate);
    clearTimeout(this.moveTimer);
    this.win.off('move', this.moving);
    this.win.off('moved', this.snap);
    this.win.off('hide', this.reset);
    this.win.off('blur', this.release);
    this.win.webContents.off('before-input-event', this.key);
    if (!this.win.isDestroyed()) {
      this.reveal();
      this.win.setIgnoreMouseEvents(false);
      this.setOpacity(1);
    }
  }
}
