export interface UpdatePreferences {
  automatic: boolean;
  autoDownload: boolean;
  onExit: boolean;
}
export type UpdateCommand = { type: 'update' } & (
  | { action: 'check' | 'download' | 'cancel' | 'install' | 'skip' | 'later' | 'release' }
  | { action: 'preference'; key: keyof UpdatePreferences; enabled: boolean }
);
export interface UpdateView {
  current: string;
  supported: boolean;
  preferences: UpdatePreferences;
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'verifying' | 'ready' | 'installing';
  latest?: { version: string; size: number; notes: string };
  bytes: number;
  speed: number;
  badge: boolean;
  checkedAt?: number;
  message?: string;
  result?: string;
}
