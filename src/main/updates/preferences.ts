import type { UpdatePreferences } from '@/shared/contracts/update';
import { isVersion } from './manifest';
export interface UpdateSettings extends UpdatePreferences {
  checkedAt?: number;
  skipped?: string;
  remindAt?: number;
  pending?: string;
  result?: string;
}
export function settingsFrom(raw: unknown): UpdateSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<UpdateSettings>;
  return {
    automatic: source.automatic !== false,
    autoDownload: source.autoDownload === true,
    onExit: source.onExit === true,
    checkedAt: typeof source.checkedAt === 'number' ? source.checkedAt : undefined,
    skipped: isVersion(source.skipped) ? source.skipped : undefined,
    remindAt: typeof source.remindAt === 'number' ? source.remindAt : undefined,
    pending: isVersion(source.pending) ? source.pending : undefined,
    result: typeof source.result === 'string' ? source.result : undefined,
  };
}

export function preferencesOf(settings: UpdateSettings): UpdatePreferences {
  const { automatic, autoDownload, onExit } = settings;
  return { automatic, autoDownload, onExit };
}

export function shouldRemind(settings: UpdateSettings, version: string, now: number) {
  return settings.skipped !== version && (settings.remindAt ?? 0) <= now;
}
