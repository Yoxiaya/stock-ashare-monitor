import { app, safeStorage } from 'electron';
import { join } from 'node:path';
import { refreshCredentials } from '@/main/providers/futu/oauth';
import type { Credentials } from '@/main/providers/futu/oauth';
import { parseSavedGrant, WindowsGrantStore } from '@/main/providers/futu/credential-store';
import type { SavedGrant } from '@/main/providers/futu/credential-store';
import { readSetting, writeSetting } from '@/main/database/settings';

export let grantStore: WindowsGrantStore | undefined;
export let savedGrant: SavedGrant | undefined;
export let authorizationMessage = '';
let credentials: Credentials | undefined;
let renewing: Promise<Credentials> | undefined;
export async function storeCredentials(value: Credentials) {
  if (renewing) {
    try {
      await renewing;
    } catch {
      console.warn('旧授权续期失败，继续保存新授权。');
    }
  }
  const grant = parseSavedGrant(value);
  if (grantStore) await grantStore.save(grant);
  else {
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value));
    writeSetting('credentials', encrypted.toString('base64'));
  }
  savedGrant = grant;
  credentials = value;
  authorizationMessage = '';
}
export async function restoreAuthorization() {
  if (process.platform === 'win32') {
    grantStore = new WindowsGrantStore(join(app.getPath('appData'), 'A股盯盘', 'futu-authorization.dpapi'));
  }

  try {
    savedGrant = await grantStore?.load();
    if (savedGrant) return;
    const encrypted = readSetting<string>('credentials', '');
    if (!encrypted) return;
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'));
    const legacy = JSON.parse(result);
    const grant = parseSavedGrant(legacy);
    savedGrant = grantStore ? await grantStore.save(grant, true) : grant;
    if (
      savedGrant.clientId === grant.clientId &&
      savedGrant.refreshToken === grant.refreshToken &&
      typeof legacy.accessToken === 'string' &&
      Number.isFinite(legacy.expiresAt)
    ) {
      credentials = { ...grant, accessToken: legacy.accessToken, expiresAt: legacy.expiresAt };
    }
  } catch (error) {
    authorizationMessage =
      error instanceof Error && error.message.startsWith('本地富途')
        ? error.message
        : '未能恢复本地富途授权，请重新授权。';
  }
}

export async function getToken(force = false) {
  if (!force && credentials && credentials.expiresAt - Date.now() > 90_000) return credentials.accessToken;
  if (!renewing) {
    renewing = (async () => {
      const latest = grantStore ? await grantStore.load() : savedGrant;
      if (!latest) throw new Error('请重新连接富途。');
      const value = await refreshCredentials(latest);
      savedGrant = latest;
      credentials = value;
      return value;
    })().finally(() => {
      renewing = undefined;
    });
  }
  return (await renewing).accessToken;
}
