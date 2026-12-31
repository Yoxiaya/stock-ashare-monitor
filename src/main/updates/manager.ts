import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { UpdateCommand, UpdateView } from '@/shared/contracts/update';
import { installerName, newer, UpdateError, verifyManifest, type Manifest } from './manifest';
import { preferencesOf, shouldRemind, type UpdateSettings } from './preferences';
import { cleanDownloads, verifyForInstall } from './install';
import { downloadInstaller, validInstaller } from './download';
import { checkLatest, type UpdateRequest } from './transport';

const START_DELAY_MS = 30000;
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
interface Services {
  request: UpdateRequest;
  current: string;
  supported: boolean;
  directory: string;
  settings: UpdateSettings;
  save: (settings: UpdateSettings) => void;
  cached: () => unknown;
  cache: (manifest: Manifest | undefined) => void;
  publish: () => void;
  openRelease: () => Promise<void>;
  quit: () => void;
  prepare: () => void;
  launch: (path: string, restart: boolean) => Promise<void>;
  failedExit: (message: string) => void;
}

export class UpdateManager {
  private status: UpdateView;
  private settings: UpdateSettings;
  private release?: Manifest;
  private operation?: AbortController;
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly services: Services) {
    const { current, supported, settings } = services;
    this.settings = settings;
    this.status = {
      current,
      supported,
      phase: 'idle',
      preferences: preferencesOf(settings),
      bytes: 0,
      speed: 0,
      badge: false,
    };
  }

  get view(): UpdateView {
    const { checkedAt, result } = this.settings;
    const badge = !!this.release && shouldRemind(this.settings, this.release.version, Date.now());
    return { ...this.status, checkedAt, result, badge, preferences: preferencesOf(this.settings) };
  }

  private change(patch: Partial<UpdateView>) {
    this.status = { ...this.status, ...patch };
    if (!this.stopped) this.services.publish();
  }
  private save(patch: Partial<UpdateSettings>) {
    const next = { ...this.settings, ...patch };
    this.services.save(next);
    this.settings = next;
    this.services.publish();
  }
  private path(release: Manifest) {
    return join(this.services.directory, installerName(release.version));
  }
  private offer(manifest?: Manifest) {
    this.release = manifest;
    const latest = manifest
      ? { version: manifest.version, size: manifest.size, notes: manifest.notes }
      : undefined;
    this.change({ latest, phase: latest ? 'available' : 'idle', bytes: 0, speed: 0, message: undefined });
  }
  private async restore(signal: AbortSignal) {
    const { current, directory, cached, cache } = this.services;
    const pending = this.settings.pending;
    if (pending) {
      const done = !newer(pending, current);
      this.save({
        pending: undefined,
        onExit: done && this.settings.onExit,
        result: done
          ? '已更新到 v' + current
          : '上次安装未完成，已关闭退出时安装。备份已保留，可重试或手动安装。',
      });
    }
    cleanDownloads(directory, current);
    const saved = cached();
    if (!saved) return;
    const version = (saved as Partial<Manifest>).version;
    if (typeof version === 'string' && !newer(version, current)) return cache(undefined);
    const manifest = verifyManifest(saved, current);
    this.offer(manifest);
    const path = this.path(manifest);
    if (!existsSync(path)) return;
    this.change({ phase: 'verifying' });
    if (!(await validInstaller(path, manifest, signal))) {
      rmSync(path, { force: true });
      throw new UpdateError('缓存的安装包校验失败，请重新下载。');
    }
    this.change({ phase: 'ready', bytes: manifest.size });
  }
  start() {
    if (!this.status.supported) return;
    void this.runTask(signal => this.restore(signal));
    const tick = () => {
      if (this.stopped) return;
      if (this.settings.automatic && !this.operation) void this.runTask(signal => this.check(signal, false));
      this.timer = setTimeout(tick, CHECK_INTERVAL_MS);
    };
    this.timer = setTimeout(tick, START_DELAY_MS);
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.operation?.abort();
  }

  private async check(signal: AbortSignal, manual: boolean) {
    const { current, cache } = this.services;
    const previous = this.release;
    const ready = this.status.phase === 'ready';
    this.change({ phase: 'checking', message: undefined });
    const manifest = await checkLatest(current, signal, this.services.request);
    signal.throwIfAborted();
    this.save({ checkedAt: Date.now(), ...(manual ? { skipped: undefined, remindAt: undefined } : {}) });
    if (ready && manifest && previous?.signature === manifest.signature) {
      this.change({ phase: 'ready' });
      return;
    }
    cache(manifest);
    this.offer(manifest);
    if (!manifest) return this.change({ message: '已是最新正式版。' });
    const allowed = shouldRemind(this.settings, manifest.version, Date.now());
    if (this.settings.autoDownload && allowed) await this.download(signal);
  }

  private async download(signal: AbortSignal) {
    const manifest = this.release;
    if (!manifest) throw new UpdateError('请先检查更新。');
    this.change({ phase: 'downloading', message: undefined, speed: 0 });
    mkdirSync(this.services.directory, { recursive: true });
    await downloadInstaller(
      {
        path: this.path(manifest),
        manifest,
        signal,
        progress: (bytes, speed) => this.change({ bytes, speed }),
        verifying: () => this.change({ phase: 'verifying', speed: 0 }),
      },
      this.services.request,
    );
    this.change({ phase: 'ready', bytes: manifest.size });
  }

  private async install(signal: AbortSignal, restart: boolean) {
    if (!this.release || this.status.phase !== 'ready') throw new UpdateError('请先完成下载。');
    const { current, directory, prepare, launch, quit } = this.services;
    this.change({ phase: 'installing', message: undefined });
    const path = await verifyForInstall(directory, this.release, current, signal);
    signal.throwIfAborted();
    prepare();
    this.save({ pending: this.release.version, result: undefined });
    try {
      await launch(path, restart);
    } catch (error) {
      this.save({ pending: undefined, onExit: false });
      throw error;
    }
    quit();
  }

  private async runTask(task: (signal: AbortSignal) => Promise<void>) {
    if (this.stopped || this.operation) return;
    const controller = new AbortController();
    this.operation = controller;
    const ready = this.status.phase === 'ready' ? this.release : undefined;
    try {
      await task(controller.signal);
    } catch (error) {
      if (this.stopped) return;
      const message = controller.signal.aborted
        ? '下载已取消，可继续下载。'
        : error instanceof UpdateError
          ? error.message
          : '更新失败，请检查网络和本地存储后重试。';
      const cached = ready && ready === this.release && existsSync(this.path(ready));
      this.change({ phase: cached ? 'ready' : this.release ? 'available' : 'idle', message, speed: 0 });
    } finally {
      this.operation = undefined;
    }
  }

  quitFromTray() {
    if (this.status.phase === 'installing') return;
    if (!this.settings.onExit || !this.view.badge || this.status.phase !== 'ready' || this.operation)
      return this.services.quit();
    void this.installOnExit();
  }
  private async installOnExit() {
    await this.runTask(signal => this.install(signal, false));
    if (!this.stopped && this.status.message) this.services.failedExit(this.status.message);
  }

  handle(command: UpdateCommand) {
    if (command.action === 'release') {
      void this.openRelease();
      return;
    }
    if (!this.status.supported) return { error: '仅 Windows x64 安装版支持自动更新。' };
    if (command.action === 'cancel' && this.status.phase === 'downloading') {
      this.operation?.abort();
      return;
    }
    if (this.operation) return { error: '更新操作进行中，请稍候。' };
    try {
      return this.dispatch(command);
    } catch {
      return { error: '无法保存更新设置。' };
    }
  }

  private dispatch(command: UpdateCommand) {
    switch (command.action) {
      case 'check':
        void this.runTask(signal => this.check(signal, true));
        return;
      case 'download':
        if (this.status.phase !== 'available') return { error: '暂无可下载的更新。' };
        void this.runTask(signal => this.download(signal));
        return;
      case 'install':
        void this.runTask(signal => this.install(signal, true));
        return;
      case 'skip':
        this.save({ skipped: this.release?.version });
        return;
      case 'later':
        this.save({ remindAt: Date.now() + CHECK_INTERVAL_MS });
        return;
      case 'preference':
        if (
          ['automatic', 'autoDownload', 'onExit'].includes(command.key) &&
          typeof command.enabled === 'boolean'
        ) {
          this.save({ [command.key]: command.enabled });
          return;
        }
    }
    return { error: '更新操作无效。' };
  }
  private async openRelease() {
    try {
      await this.services.openRelease();
    } catch {
      this.change({ message: '无法打开 GitHub 发布页，请检查默认浏览器。' });
    }
  }
}
