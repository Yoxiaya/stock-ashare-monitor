import { createPublicKey, verify } from 'node:crypto';
import { UPDATE_PUBLIC_KEY } from './public-key';

const VERSION = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const MAX_INSTALLER_BYTES = 512 * 1024 * 1024;
export const REPOSITORY = 'Yoxiaya/stock-ashare-monitor';
export const RELEASE_PAGE = 'https://github.com/' + REPOSITORY + '/releases/latest';
export const LATEST_API = 'https://api.github.com/repos/' + REPOSITORY + '/releases/latest';

export interface Manifest {
  version: string;
  sha256: string;
  size: number;
  notes: string;
  signature: string;
}
export class UpdateError extends Error {}
export function isVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION.test(value);
}

export function newer(version: string, current: string) {
  if (!isVersion(version) || !isVersion(current)) throw new UpdateError('版本号格式无效。');
  const parts = current.split('.').map(Number);
  for (const [index, part] of version.split('.').entries()) {
    const difference = Number(part) - parts[index];
    if (difference) return difference > 0;
  }
  return false;
}

export function latestVersion(release: unknown) {
  if (
    !release ||
    typeof release !== 'object' ||
    !('draft' in release) ||
    release.draft !== false ||
    !('prerelease' in release) ||
    release.prerelease !== false ||
    !('tag_name' in release) ||
    typeof release.tag_name !== 'string' ||
    !release.tag_name.startsWith('v') ||
    !isVersion(release.tag_name.slice(1))
  )
    throw new UpdateError('未找到有效的正式版。');
  return release.tag_name.slice(1);
}

export function installerName(version: string) {
  if (!isVersion(version)) throw new UpdateError('安装包版本无效。');
  return 'Suijian-' + version + '-win-x64-Setup.exe';
}

export function releaseUrl(version: string, kind: 'manifest' | 'installer') {
  const name = kind === 'installer' ? installerName(version) : 'update.json';
  return 'https://github.com/' + REPOSITORY + '/releases/download/v' + version + '/' + name;
}

// 使用固定字段顺序，与发布脚本保持一致。文件名和仓库由客户端固定。
export function verifyManifest(input: unknown, current: string): Manifest {
  const invalid = new UpdateError('更新清单或签名无效，已阻止更新。');
  if (!input || typeof input !== 'object') throw invalid;
  const { version, size, sha256, notes, signature } = input as Partial<Manifest>;
  if (
    !isVersion(version) ||
    !newer(version, current) ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_INSTALLER_BYTES ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    typeof notes !== 'string' ||
    notes.length > 16000 ||
    typeof signature !== 'string' ||
    !/^[A-Za-z0-9+/]{86}==$/.test(signature)
  )
    throw invalid;
  const data = { version, size, sha256, notes };
  const key = createPublicKey({ key: Buffer.from(UPDATE_PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' });
  if (!verify(null, Buffer.from(JSON.stringify(data)), key, Buffer.from(signature, 'base64'))) throw invalid;
  return { ...data, signature };
}
